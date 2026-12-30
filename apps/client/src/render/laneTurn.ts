/**
 * The change of side of a traveller on a road (#1159): it walks on the right of its way, so where
 * its way turns (at a city, or back on the same road) the side changes at once. The drawn place
 * eases from the old side to the new one over `LANE_TURN.length` of the road walked: a short curve,
 * with less motion too (without it the helmet jumps sideways). A function of the places drawn so
 * far, not of time: it stands still when the picture does. Pure, no PixiJS.
 */
import type { Point } from './camera.ts';

export const LANE_TURN = {
  /** The road walked over which the side changes, world units. */
  length: 24,
  /** Farther than this from where it was drawn last, the traveller was not followed: no curve. */
  near: 32,
} as const;

interface Turn {
  /** The road and the way along it. */
  way: string;
  /** Where on the axis of its road it was last, and how far to the side it was drawn. */
  at: Point;
  side: Point;
  /** The side the curve starts from, and how far along the road it started. */
  from: Point;
  start: number;
  stamp: number;
}

const HERE: Point = { x: 0, y: 0 };

export class LaneTurns {
  private readonly turns = new Map<string, Turn>();

  /** `id` stands in a city drawn at `at`: when it leaves, its side grows from the middle. */
  stand(id: string, at: Point, stamp: number): void {
    this.turns.set(id, { way: '', at, side: HERE, from: HERE, start: 0, stamp });
  }

  /**
   * Where `id` is drawn: `at` on the axis of the road of `way`, `walked` world units along it, its
   * lane `lane` to the side of that.
   */
  place(id: string, way: string, at: Point, lane: Point, walked: number, stamp: number): Point {
    let turn = this.turns.get(id);
    if (turn === undefined || Math.hypot(at.x - turn.at.x, at.y - turn.at.y) > LANE_TURN.near) {
      turn = { way, at, side: lane, from: lane, start: walked, stamp };
      this.turns.set(id, turn);
    } else if (turn.way !== way) {
      turn.way = way;
      turn.from = turn.side;
      turn.start = walked;
    }
    const share = Math.min(1, Math.abs(walked - turn.start) / LANE_TURN.length);
    const ease = share * share * (3 - 2 * share);
    turn.side = {
      x: turn.from.x + (lane.x - turn.from.x) * ease,
      y: turn.from.y + (lane.y - turn.from.y) * ease,
    };
    turn.at = at;
    turn.stamp = stamp;
    return { x: at.x + turn.side.x, y: at.y + turn.side.y };
  }

  /** Forget whoever was not drawn in the frame `stamp`. */
  sweep(stamp: number): void {
    for (const [id, turn] of this.turns) if (turn.stamp !== stamp) this.turns.delete(id);
  }
}
