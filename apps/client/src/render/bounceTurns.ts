/**
 * Who was thrown back and is on its way home (#1160, ui-style 98.3). The view does not carry it: a group that
 * walks back may have been called back, or could not pay for a city. So a turn is opened only by the end of a
 * fight (`fight_ended`, sent to both players), for a group or enemy figure `LineTeller` saw leave it, and it is
 * followed as long as that piece is sent and walks that road.
 *
 * How much of the sign is left comes from the place on the road, so a pause, a seek and a reconnect show
 * the same as watching does. Pure: no PixiJS, no clock.
 */
import { EDGE_LENGTH, type RenderFrame } from '../net/interpolate.ts';
import type { MapFile, PlayerId } from '../protocol.gen.ts';
import type { Helm } from './lineStory.ts';

/** One group (or enemy figure) that goes home from one fight. */
export interface Bounce {
  readonly fight: string;
  /** The group or the figure. */
  readonly id: string;
  readonly side: PlayerId;
  /** The helmets have closed up and turn to go, by the clock of the stories. */
  readonly t: number;
  /** The helmet of the line-up that stands for it at first. */
  readonly helm: Helm;
  readonly road: number;
  /** Home is the end `b` of the road. */
  readonly homeB: boolean;
  /** What was left of the road when it turned, and what is left now, thousandths of the road. */
  readonly from: number;
  readonly left: number;
}

interface Turn {
  readonly fight: string;
  readonly t: number;
  readonly helm: Helm;
  readonly id: string;
  road: number | null;
  homeB: boolean;
  from: number | null;
  left: number;
  clock: number;
  /** After a gap in the frames: is it still the same way home? Known once it has come nearer. */
  unsure: boolean;
}

/** Steps back smaller than this are the rounding of two snapshots, thousandths of the road. */
const ROUNDING = 1;

export class BounceTurns {
  private turns: Turn[] = [];

  constructor(private readonly map: MapFile) {}

  /** Those on their way home now, the oldest first. */
  list(): readonly Bounce[] {
    return this.turns.flatMap(({ fight, id, t, helm, road, homeB, from, left, unsure }) =>
      from === null || road === null || unsure
        ? []
        : [{ fight, id, side: helm.side, t, helm, road, homeB, from, left }],
    );
  }

  clear(): void {
    this.turns = [];
  }

  /** The picture jumped ahead (a reconnect): who still walks the same way home keeps its sign. */
  jumped(): void {
    for (const turn of this.turns) {
      turn.unsure = true;
      turn.clock = -Infinity;
    }
  }

  /** The helmets of a beaten side that turn to go home at `t`. */
  add(fight: string, helms: readonly Helm[], t: number): void {
    for (const helm of helms) {
      const { mover } = helm;
      if (mover === null || helm.keys.at(-1)?.spot.at !== 'mover') continue;
      this.turns.push({
        fight,
        t,
        helm,
        id: mover.id,
        road: null,
        homeB: true,
        from: null,
        left: EDGE_LENGTH,
        clock: -Infinity,
        unsure: false,
      });
    }
  }

  /** `clock`: the clock of the stories at `frame`. */
  update(frame: RenderFrame, clock: number): void {
    if (this.turns.length > 0)
      this.turns = this.turns.filter((turn) => this.follow(turn, frame, clock));
  }

  private follow(turn: Turn, frame: RenderFrame, clock: number): boolean {
    const { fights } = frame.base.view;
    if (fights.some((f) => f.id !== turn.fight && f.groups.includes(turn.id))) return false;
    const at = this.wayHome(turn.id, frame);
    if (at === null) return clock < turn.t;
    if (turn.from !== null) {
      // It has been home and leaves again, or it was called back to the fight.
      const same = turn.road === at.road && turn.homeB === at.homeB;
      if (!same || at.left > turn.left + ROUNDING) return false;
      if (at.left < turn.left && turn.clock !== -Infinity) turn.unsure = false;
    } else if (clock >= turn.t) {
      // Where it was in the moment of the turn, whatever the step of the frames.
      const step = clock - turn.clock;
      const before = turn.road === at.road && step > 0 ? turn.left : at.left;
      const part = step > 0 ? Math.max(0, (turn.t - turn.clock) / step) : 1;
      turn.from = before + (at.left - before) * part;
    }
    turn.road = at.road;
    turn.homeB = at.homeB;
    turn.left = at.left;
    turn.clock = clock;
    return true;
  }

  /** The road somebody goes home on and what is left of it; `null`: not sent, or on no road. */
  private wayHome(
    id: string,
    frame: RenderFrame,
  ): { road: number; homeB: boolean; left: number } | null {
    const own = frame.groups.find((g) => g.group.id === id)?.location;
    if (own?.kind === 'edge')
      return {
        road: own.edge,
        homeB: this.map.edges[own.edge]?.b === own.from_node,
        left: own.progress,
      };
    const foe = frame.enemies.find((e) => e.figure.id === id);
    if (own !== undefined || foe === undefined) return null;
    const homeB = foe.figure.toward_b;
    return { road: foe.edge, homeB, left: homeB ? EDGE_LENGTH - foe.pos : foe.pos };
  }
}
