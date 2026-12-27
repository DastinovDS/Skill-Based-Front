/**
 * Where a line-up stands: the four arrangements of the round, in css px round the city (or the meeting
 * point of a road). Everything is measured along the axis, the line from the place to the enemy.
 */
import type { Slot } from './drills.ts';
import type { VariantId } from './look.ts';

export interface Pt {
  readonly x: number;
  readonly y: number;
}
export interface Stand extends Pt {
  /** The size of the helmet, 1 is the usual one of the line-up. */
  readonly s: number;
}

export interface Field {
  readonly variant: Exclude<VariantId, 'T0'>;
  /** The angle from the place towards the side that stands outside. */
  readonly axis: number;
  /** The radius of the capacity ring, css px; 0 on a road. */
  readonly ring: number;
  /** The scale of the helmets. */
  readonly k: number;
  /** How much farther out than usual the whole line-up stands; on a road, how far along it. */
  readonly push: number;
  /** The rows behind the front of the inner and the outer side. */
  readonly depth: readonly [number, number];
  readonly width: readonly [number, number];
  /** Somebody of the inner, the outer side carries a chevron: its helmets get the room for one. */
  readonly marks: readonly [boolean, boolean];
}

/** The room of one helmet, css px at scale 1: its width, its height without and with a chevron over it. */
const ROOM = { w: 21.5, h: 19, marked: 27 } as const;

/**
 * From helmet to helmet in the direction `a`. A chevron stands over its helmet, so a line that runs up
 * the screen needs more room than one that runs across it.
 */
function pitch(f: Field, outer: boolean, a: number): number {
  const h = f.marks[outer ? 1 : 0] ? ROOM.marked : ROOM.h;
  return f.k / Math.hypot(Math.cos(a) / ROOM.w, Math.sin(a) / h);
}
/** From front to front. */
const GAP = { A: 40, B: 42, C: 42, D: 42 } as const;

const polar = (a: number, r: number): Pt => ({ x: r * Math.cos(a), y: r * Math.sin(a) });

/** The angle of the place `x` on an arc of radius `r`: the helmets keep the room their direction needs. */
function arcAngle(f: Field, outer: boolean, x: number, r: number): number {
  let a = f.axis;
  const n = Math.ceil(Math.abs(x) * 6);
  for (let i = 0; i < n; i++) a += ((x / n) * pitch(f, outer, a + Math.PI / 2)) / r;
  return a;
}

/** The place of `slot`; `outer`: the side that came by the road (an attacker), else the one in the city. */
export function standAt(f: Field, outer: boolean, slot: Slot): Stand {
  const { k, ring, axis, push } = f;
  const ux = Math.cos(axis);
  const uy = Math.sin(axis);
  const put = (along: number, across: number, s = 1): Stand => ({
    x: ux * along - uy * across,
    y: uy * along + ux * across,
    s: s * k,
  });
  const step = slot.up ? 5 * k : 0;
  const across = pitch(f, outer, axis + Math.PI / 2);
  const along = Math.max(pitch(f, outer, axis), 20 * k);
  const close = 0.84;
  const half = (GAP[f.variant] / 2) * k;
  if (ring === 0) {
    // A road: both sides stand off the meeting point, their fronts towards it. `push` moves both along the road,
    // off a city that stands close.
    const sign = outer ? 1 : -1;
    if (f.variant === 'D') {
      if (slot.duel) return put(push + sign * half, 0, 1.15);
      return put(push + sign * (half + 23 * k + slot.row * along * close), slot.x * across * close, 0.85);
    }
    return put(push + sign * (half + slot.row * along - step), slot.x * across);
  }
  switch (f.variant) {
    case 'A': {
      // Arcs round one middle. With many ranks it lies behind the city, so the rearmost still have room.
      const front = ring + 5 * k + push;
      const back = Math.max(0, 25 * k - (front - Math.max(1, f.depth[0]) * Math.max(pitch(f, false, axis), 20 * k)));
      const r = front + back + (outer ? GAP.A * k + slot.row * along - step : step - slot.row * along);
      const p = polar(arcAngle(f, outer, slot.x, r), r);
      return { x: p.x - ux * back, y: p.y - uy * back, s: k };
    }
    case 'B': {
      const front = ring + 13 * k + push + Math.max(1, f.depth[0]) * Math.max(pitch(f, false, axis), 20 * k);
      if (outer) return put(front + GAP.B * k + slot.row * along - step, slot.x * across);
      return put(front - slot.row * along + step, slot.x * across);
    }
    case 'C': {
      const front = ring + 9 * k + push;
      if (outer) return put(front + GAP.C * k + slot.row * along - step, slot.x * across);
      return put(front - slot.row * along + step, slot.x * across);
    }
    case 'D': {
      const front = ring + 6 * k + push;
      if (outer) {
        if (slot.duel) return put(front + GAP.D * k, 0, 1.15);
        return put(front + (GAP.D + 23) * k + slot.row * along * close, slot.x * across * close, 0.85);
      }
      if (slot.duel) return put(front, 0, 1.15);
      const rows = f.depth[0];
      return put((rows / 2 - slot.row) * along * close - k, slot.x * across * close, 0.85);
    }
  }
}

/** The boxes a line-up may fill, css px round the place: every slot of its ranks, the step back too. */
export function footprint(f: Field): { x: number; y: number; half: number }[] {
  const out: { x: number; y: number; half: number }[] = [];
  for (const outer of [false, true]) {
    const i = outer ? 1 : 0;
    const w = f.width[i];
    for (let row = 0; row <= Math.max(f.variant === 'A' || f.variant === 'B' ? 1 : 0, f.depth[i]); row++) {
      for (let c = 0; c < w; c++) {
        const p = standAt(f, outer, { x: c - (w - 1) / 2, row, up: false, duel: false });
        out.push({ x: p.x, y: p.y, half: 10 * p.s });
      }
    }
    if (f.variant === 'D') {
      const p = standAt(f, outer, { x: 0, row: 0, up: true, duel: true });
      out.push({ x: p.x, y: p.y, half: 10 * p.s });
    }
  }
  return out;
}
