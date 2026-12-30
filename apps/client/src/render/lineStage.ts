/**
 * What the rest of the map shows while line-ups stand (#1077): the frame without the pieces the line-ups
 * draw themselves, and a taken city still as it was until the winner has walked in and paid. The numbers
 * of the match (HUD, scoreboard) do not wait; only the picture of the map does. Pure.
 */
import {
  EDGE_LENGTH,
  type RenderEnemy,
  type RenderFrame,
  type RenderGroup,
} from '../net/interpolate.ts';
import type { MapFile, NodeView, PlayerId, SnapshotMsg, View } from '../protocol.gen.ts';
import type { Held } from './linePlace.ts';
import { BEAT, type Story } from './lineStory.ts';

export interface Staged {
  /** The frame for the other views; the same object as the one given while there is no fight. */
  readonly frame: RenderFrame;
  /** The places whose fight is still on the picture: no store row, no helmet of their own. */
  readonly busy: ReadonlySet<number>;
  /** Of these the ones with a helmet of the line-up inside the city. */
  readonly inside: ReadonlySet<number>;
  /** The groups and figures the line-ups stand for, by id. */
  readonly taken: ReadonlySet<string>;
}

const NOBODY: ReadonlySet<number> = new Set();
const NOTHING: ReadonlySet<string> = new Set();
const NOWHERE: ReadonlyMap<string, Held> = new Map();
/** How far into its way a helmet is over the edge of the city. */
const CROSSED = 0.55;

/** The defenders are still walking out, or a helmet of the end stands on the city or crosses its edge. */
function insideAt(story: Story, t: number): boolean {
  if (story.attacker !== null && !story.under && t < story.start + BEAT.open / 2) return true;
  return story.helms.some((h) => {
    if (t < h.t0 || t >= h.gone) return false;
    let inside = false;
    for (const key of h.keys) {
      if (key.t0 > t) break;
      const q = key.t1 > key.t0 ? (t - key.t0) / (key.t1 - key.t0) : 1;
      if (key.spot.at === 'centre') inside = inside || q >= CROSSED;
      else if (q >= CROSSED) inside = false;
    }
    return inside;
  });
}

const EMPTY_SEEN = { enemy_modes: [], enemy_units: 0, enemy_charged: 0, enemy_range: null };

export class LineStage {
  private key = '';
  private from: SnapshotMsg | null = null;
  private base: SnapshotMsg | null = null;

  constructor(
    private readonly map: MapFile,
    private readonly me: PlayerId,
  ) {}

  /**
   * `t`: the clock of the stories; `held`: the pieces the line-ups hold back on their roads
   * (`LinePlaces.held`).
   */
  stage(
    frame: RenderFrame,
    stories: readonly Story[],
    t: number,
    held: ReadonlyMap<string, Held> = NOWHERE,
  ): Staged {
    const on = stories.filter((s) => t < s.over);
    if (on.length === 0) {
      this.from = null;
      this.base = null;
      return { frame, busy: NOBODY, inside: NOBODY, taken: NOTHING };
    }
    const busy = new Set<number>();
    const inside = new Set<number>();
    const taken = new Set<string>();
    const kept: Story[] = [];
    const phases: string[] = [];
    for (const s of on) {
      const fights = s.end === null || frame.base.tick < s.gone;
      if (fights) for (const id of s.taken) taken.add(id);
      for (const h of s.helms) if (h.mover !== null && t < h.gone) taken.add(h.mover.id);
      const calm = t >= s.calm;
      const holds = s.flip !== null && t < s.flip && s.was !== null;
      if (holds) kept.push(s);
      if (s.node !== null && !calm) {
        busy.add(s.node);
        if (insideAt(s, t)) inside.add(s.node);
      }
      phases.push(`${s.key}${holds ? 'h' : ''}${calm ? 'c' : ''}${fights ? 'f' : ''}`);
    }
    phases.push([...taken].sort().join(), [...inside].join());
    const key = phases.join('|');
    if (this.base === null || this.from !== frame.base || this.key !== key) {
      this.key = key;
      this.from = frame.base;
      this.base = { ...frame.base, view: this.view(frame.base.view, busy, kept, taken) };
    }
    const touches = (edge: number, node: number | null): boolean => {
      const e = this.map.edges[edge];
      return node !== null && (e?.a === node || e?.b === node);
    };
    const late = this.late(on, held, taken);
    return {
      frame: {
        ...frame,
        base: this.base,
        groups: [
          ...frame.groups.filter(
            (g) =>
              !taken.has(g.group.id) &&
              !late.ids.has(g.group.id) &&
              !(g.location.kind === 'node' && busy.has(g.location.node)),
          ),
          ...late.groups,
        ],
        enemies: [...frame.enemies.filter((e) => !taken.has(e.figure.id)), ...late.enemies],
        // No charge travels to a city on the picture before it is taken there.
        packets: frame.packets.filter((p) => !kept.some((s) => touches(p.packet.edge, s.node))),
      },
      busy,
      inside,
      taken,
    };
  }

  /**
   * Who came to the place after the fight, while the picture still has them on the way there: they walk
   * on behind the winner as the pieces they were (#1136).
   */
  private late(
    stories: readonly Story[],
    held: ReadonlyMap<string, Held>,
    taken: ReadonlySet<string>,
  ): { ids: ReadonlySet<string>; groups: RenderGroup[]; enemies: RenderEnemy[] } {
    const ids = new Set<string>();
    const groups: RenderGroup[] = [];
    const enemies: RenderEnemy[] = [];
    for (const s of stories)
      for (const w of s.waiting.values()) {
        if (w.how !== 'arrived' || w.piece === null || ids.has(w.id)) continue;
        if (!held.has(w.id) || taken.has(w.id)) continue;
        ids.add(w.id);
        if ('figure' in w.piece) enemies.push({ ...w.piece, pos: w.toB ? EDGE_LENGTH : 0 });
        else groups.push({ ...w.piece, group: { ...w.piece.group, order: null } });
      }
    return { ids, groups, enemies };
  }

  private view(
    view: View,
    busy: ReadonlySet<number>,
    held: readonly Story[],
    taken: ReadonlySet<string>,
  ): View {
    const old = new Map<number, NodeView>();
    for (const s of held) {
      const node = s.node === null ? undefined : s.was?.nodes[s.node];
      if (node !== undefined) old.set(node.id, node);
    }
    return {
      ...view,
      nodes: view.nodes.map((n) => {
        const node = old.get(n.id) ?? n;
        if (!busy.has(n.id) || node.seen === null) return node;
        return { ...node, seen: { ...node.seen, ...EMPTY_SEEN } };
      }),
      edges:
        old.size === 0
          ? view.edges
          : view.edges.map((e) => {
              // The walls of a city stand as long as the city does.
              const end = this.map.edges[e.id];
              const kept = held.flatMap((s) =>
                s.node !== null && (end?.a === s.node || end?.b === s.node)
                  ? (s.was?.edges[e.id]?.forts.filter((f) => f.node === s.node) ?? [])
                  : [],
              );
              if (kept.length === 0) return e;
              const rest = e.forts.filter((f) => !old.has(f.node));
              return {
                ...e,
                forts: [...rest, ...kept].sort((a, b) => ends(end, a) - ends(end, b)),
              };
            }),
      // An own plan whose group is held by a fight on its road: its ribbon would lie over both sides.
      intents: view.intents.filter(
        (i) =>
          i.owner !== this.me ||
          !view.groups.some(
            (g) =>
              taken.has(g.id) &&
              g.location.kind === 'edge' &&
              g.order?.planned === true &&
              g.order.dest === i.target &&
              g.location.from_node === i.origin,
          ),
      ),
    };
  }
}

const ends = (edge: { a: number } | undefined, fort: { node: number }): number =>
  fort.node === edge?.a ? 0 : 1;
