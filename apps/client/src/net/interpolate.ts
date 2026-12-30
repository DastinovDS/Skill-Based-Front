/**
 * Interpolation between two server snapshots (CLI-02, #58; AGENTS.md, 7.3).
 *
 * Pure functions of two snapshots and a render time in ticks. No extrapolation and no prediction:
 * the time is always between the two snapshots, and whatever cannot be interpolated honestly
 * (a group that changed edge, appeared or vanished) stays as in the earlier snapshot until the
 * later one becomes the base; a traveller that went on through a city is followed by `throughCities`,
 * which needs the map. Progress is in thousandths of an edge, as on the wire.
 */
import type {
  EnemyGroup,
  GroupView,
  Location,
  MapFile,
  PacketView,
  PlayerId,
  SnapshotMsg,
} from '../protocol.gen.ts';

/** A full edge in thousandths (`OnEdgeLoc.progress`). */
export const EDGE_LENGTH = 1000;

export interface RenderGroup {
  group: GroupView;
  /** Whose group it is, when the source shows both sides (the replay viewer); default: own. */
  owner?: PlayerId;
  /** Where to draw the group now; `progress` may be fractional. */
  location: Location;
  /** How far, 0 to 1, the group is into the tick in which it reaches the city at the end of its road. */
  arriving?: number;
}

export interface RenderPacket {
  packet: PacketView;
  /** Whose packet it is, when the source shows both sides (the replay viewer); default: own. */
  owner?: PlayerId;
  /** In thousandths, `0` at `depart_tick` and `EDGE_LENGTH` at `arrive_tick`. */
  progress: number;
}

/** An enemy figure on a half of a road in sight (DEC-33) and where to draw it now. */
export interface RenderEnemy {
  /** The road it is on. */
  edge: number;
  figure: EnemyGroup;
  /** Position in thousandths from the end `a`; fractional between two snapshots. */
  pos: number;
}

export interface RenderFrame {
  /** Render time in ticks (fractional). */
  tick: number;
  /** The snapshot the frame is built on: nodes, edges, intents and the set of entities. */
  base: SnapshotMsg;
  groups: RenderGroup[];
  packets: RenderPacket[];
  /** The enemy figures of the base snapshot, each at its place now. */
  enemies: RenderEnemy[];
  /**
   * The snapshot after `base`, if it is there already: what the events between the two have led to (the
   * line-ups of the fights read it, #1077; a replay has two snapshots a second).
   */
  next?: SnapshotMsg | null;
  /**
   * How many ticks the picture has run on while no snapshot came (the match is over, a tutorial card
   * holds it): what is still being played out (the end of a fight) goes on by `tick + over`. Never falls
   * within one timeline.
   */
  over?: number;
  /** Whose each group is, when the source shows both sides (the replay viewer). */
  owners?: ReadonlyMap<string, PlayerId>;
}

const lerp = (from: number, to: number, alpha: number): number => from + (to - from) * alpha;

/**
 * Location of a group between its place in `a` and its place in `b`, `alpha` in [0, 1].
 *
 * Only motion along one edge is interpolated: edge to the same edge (forward, or backwards after
 * a bounce), node onto the edge it leaves along, edge into the node at its end. Every other change
 * between two snapshots holds `a`.
 */
export function interpolateLocation(a: Location, b: Location | null, alpha: number): Location {
  if (b === null) return a;
  if (a.kind === 'edge') {
    if (b.kind === 'edge') {
      if (a.edge !== b.edge || a.from_node !== b.from_node) return a;
      return { ...a, progress: lerp(a.progress, b.progress, alpha) };
    }
    // Arrival at the far end, or a bounce back to `from_node`. The graph is not needed: the
    // edge's end is whatever node it is not.
    const to = b.node === a.from_node ? 0 : EDGE_LENGTH;
    return { ...a, progress: lerp(a.progress, to, alpha) };
  }
  if (b.kind === 'edge' && b.from_node === a.node) {
    return { ...b, progress: lerp(0, b.progress, alpha) };
  }
  return a;
}

/** Progress of a packet at render time `tick`: a straight line from `depart_tick` to `arrive_tick`. */
export function packetProgress(packet: PacketView, tick: number): number {
  const span = packet.arrive_tick - packet.depart_tick;
  if (span <= 0) return EDGE_LENGTH;
  const done = (tick - packet.depart_tick) / span;
  return Math.min(1, Math.max(0, done)) * EDGE_LENGTH;
}

/**
 * Position of an enemy figure between its place in `a` and in `b`, `alpha` in [0, 1] (DEC-33).
 *
 * The figure is the same one only when `b` has the same `id` on the same road going the same way:
 * the server gives a group that comes out of the fog a new `id` (detail 5), so a figure that is
 * gone (arrived, or went into the fog) or whose `id` changed stays where it was in `a` and the
 * line is not drawn through the gap (one that went on through a city: `throughCities`). No
 * extrapolation either.
 */
function interpolateEnemy(
  a: RenderEnemy,
  next: ReadonlyMap<string, RenderEnemy>,
  alpha: number,
): RenderEnemy {
  const b = next.get(a.figure.id);
  if (b === undefined || b.edge !== a.edge || b.figure.toward_b !== a.figure.toward_b) return a;
  return { ...a, pos: lerp(a.pos, b.pos, alpha) };
}

function enemiesOf(snapshot: SnapshotMsg): RenderEnemy[] {
  return snapshot.view.edges.flatMap((edge) =>
    edge.enemy_groups.map((figure) => ({ edge: edge.id, figure, pos: figure.pos })),
  );
}

/**
 * The frame at render time `tick` between `a` and `b` (`null`: nothing newer yet, hold `a`).
 * `tick` is clamped to [a.tick, b.tick].
 */
export function interpolateFrame(a: SnapshotMsg, b: SnapshotMsg | null, tick: number): RenderFrame {
  const end = b === null ? a.tick : b.tick;
  const at = Math.min(end, Math.max(a.tick, tick));
  const alpha = b === null || b.tick === a.tick ? 0 : (at - a.tick) / (b.tick - a.tick);
  const next = new Map(b?.view.groups.map((g) => [g.id, g]));
  const enemies = enemiesOf(a);
  const ahead = new Map((b === null ? [] : enemiesOf(b)).map((enemy) => [enemy.figure.id, enemy]));
  return {
    tick: at,
    base: a,
    next: b,
    groups: a.view.groups.map((group) => ({
      group,
      location: interpolateLocation(group.location, next.get(group.id)?.location ?? null, alpha),
    })),
    packets: a.view.packets.map((packet) => ({ packet, progress: packetProgress(packet, at) })),
    enemies: enemies.map((enemy) => interpolateEnemy(enemy, ahead, alpha)),
  };
}

// --- Through a city (#1159) ----------------------------------------------------------------------

type OnEdge = Extract<Location, { kind: 'edge' }>;

function roadLength(map: MapFile, id: number): number {
  const edge = map.edges[id];
  const a = edge && map.nodes[edge.a];
  const b = edge && map.nodes[edge.b];
  return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
}

/** The end of road `id` that is not `node`; `null`: no such road, or it does not touch `node`. */
function otherEnd(map: MapFile, id: number, node: number): number | null {
  const edge = map.edges[id];
  if (edge === undefined) return null;
  return edge.a === node ? edge.b : edge.b === node ? edge.a : null;
}

/**
 * Where a traveller that left the road of `a` is, `alpha` of the way to `b`: over the rest of that
 * road, through the city at its end and along the next one, at one speed. Both places are the
 * server's and the city between them is where the two roads meet, so no path is guessed. `null`:
 * not such a move (the same road, or roads that do not meet there).
 */
function through(map: MapFile, a: OnEdge, b: Location, alpha: number): OnEdge | null {
  const end = otherEnd(map, a.edge, a.from_node);
  if (end === null) return null;
  let next: number;
  let stop: number;
  if (b.kind === 'edge') {
    if (b.edge === a.edge || b.from_node !== end || otherEnd(map, b.edge, end) === null)
      return null;
    next = b.edge;
    stop = b.progress;
  } else {
    // A replay has two snapshots a second: the next road may be walked to its end between them.
    if (b.node === end || b.node === a.from_node) return null;
    const road = map.edges.find((edge) => otherEnd(map, edge.id, end) === b.node);
    if (road === undefined) return null;
    next = road.id;
    stop = EDGE_LENGTH;
  }
  const first = roadLength(map, a.edge);
  const second = roadLength(map, next);
  const rest = ((EDGE_LENGTH - a.progress) / EDGE_LENGTH) * first;
  const walked = alpha * (rest + (stop / EDGE_LENGTH) * second);
  if (walked <= rest && first > 0) {
    return { ...a, progress: a.progress + (walked / first) * EDGE_LENGTH };
  }
  const progress = second > 0 ? ((walked - rest) / second) * EDGE_LENGTH : stop;
  return { kind: 'edge', edge: next, from_node: end, progress };
}

function groupThrough(
  map: MapFile,
  item: RenderGroup,
  b: Location | undefined,
  alpha: number,
): RenderGroup {
  const a = item.group.location;
  if (b === undefined) return item;
  if (a.kind === 'node') {
    // Out of a city backwards: a bounce puts the group on the road it came by, at the city's end.
    if (b.kind !== 'edge' || b.from_node === a.node) return item;
    if (otherEnd(map, b.edge, a.node) !== b.from_node) return item;
    return { ...item, location: { ...b, progress: lerp(EDGE_LENGTH, b.progress, alpha) } };
  }
  const passed = through(map, a, b, alpha);
  if (passed !== null) return { ...item, location: passed };
  return b.kind === 'node' ? { ...item, arriving: alpha } : item;
}

/** A figure as a traveller: from which end of its road, and how far (the reverse of `asFigure`). */
function travel(map: MapFile, { edge, figure, pos }: RenderEnemy): OnEdge | null {
  const road = map.edges[edge];
  if (road === undefined) return null;
  return figure.toward_b
    ? { kind: 'edge', edge, from_node: road.a, progress: pos }
    : { kind: 'edge', edge, from_node: road.b, progress: EDGE_LENGTH - pos };
}

function enemyThrough(
  map: MapFile,
  item: RenderEnemy,
  next: RenderEnemy | undefined,
  alpha: number,
): RenderEnemy {
  if (next === undefined || next.edge === item.edge) return item;
  const a = travel(map, item);
  const b = travel(map, next);
  const at = a && b && through(map, a, b, alpha);
  if (!at) return item;
  const towardB = map.edges[at.edge]?.a === at.from_node;
  return {
    edge: at.edge,
    figure: { ...item.figure, toward_b: towardB },
    pos: towardB ? at.progress : EDGE_LENGTH - at.progress,
  };
}

/**
 * The frame with whoever went on through a city between its two snapshots put on the way there
 * (#1159): a group or a figure that keeps its `id` neither stands for a snapshot nor jumps. The
 * numbers stay those of the earlier snapshot.
 */
export function throughCities(frame: RenderFrame, map: MapFile): RenderFrame {
  const { base, next, tick } = frame;
  if (!next || next.tick <= base.tick) return frame;
  const alpha = Math.min(1, Math.max(0, (tick - base.tick) / (next.tick - base.tick)));
  const places = new Map(next.view.groups.map((g) => [g.id, g.location]));
  const ahead = new Map(enemiesOf(next).map((enemy) => [enemy.figure.id, enemy]));
  return {
    ...frame,
    groups: frame.groups.map((g) => groupThrough(map, g, places.get(g.group.id), alpha)),
    enemies: frame.enemies.map((e) => enemyThrough(map, e, ahead.get(e.figure.id), alpha)),
  };
}
