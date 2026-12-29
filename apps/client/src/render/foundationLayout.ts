/**
 * The recruit queue of a city as the barracks' own foundation (#1005, D2 "Foundation", ui-style 76;
 * mockup `docs/design/mockups/recruit-plinth-d.html`): while a city recruits, its barracks stands
 * on a flat foundation of `queue_max` sockets, the barracks' ground line on the foundation's top
 * rule, the two one piece. The barracks never moves: it stands by the name (`buildingLayout.ts`).
 *
 * Pure functions, no PixiJS. What a socket shows comes from the snapshot (`recruit_queue`,
 * `recruit_progress`, `recruit_waiting`) and the ruleset (`recruit.unit_ticks`, `queue_max`).
 * Nothing about the rules is decided here (AGENTS.md 7.1). Coordinates are css px, y down.
 */
import type { Point } from './camera.ts';
import { parseCut } from './cutPath.ts';
import type { BuildingKind } from './buildingLayout.ts';
import { BUILDING, FOUNDATION } from './style.ts';
import { CUT_ICONS, CUT_SOLIDS } from '../theme/cutIcons.ts';

/** A box: `x0 < x1`, `y0 < y1`. */
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The scale of the foundation by the icon's size (1 at the 16 px icon). */
export const foundationScale = (size: number): number => size / BUILDING.ref;

/** The box of an icon's art (`CUT_ICONS`, its 26-unit box), not its casing. */
function artBox(kind: BuildingKind): Box {
  const points = parseCut(CUT_ICONS[kind]).flatMap((sub) => sub.points);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const ART: Readonly<Record<BuildingKind, Box>> = {
  barracks: artBox('barracks'),
  factory: artBox('factory'),
};

/** The barracks' ground line in its 26-unit box: the bottom of its solid. */
const GROUND = Math.max(
  ...parseCut(CUT_SOLIDS.barracks ?? '').flatMap((s) => s.points.map((p) => p.y)),
);

/** The box an icon of `size` at `at` covers, its casing included. */
export function iconBox(kind: BuildingKind, at: Point, size: number): Box {
  const s = size / BUILDING.box;
  const a = ART[kind];
  const p = (BUILDING.casing / 2) * s;
  return {
    x0: at.x + a.x0 * s - p,
    y0: at.y + a.y0 * s - p,
    x1: at.x + a.x1 * s + p,
    y1: at.y + a.y1 * s + p,
  };
}

/** The foundation's width and height at the 16 px icon (its casing not included). */
export function foundationSize(sockets: number): { width: number; height: number } {
  const n = Math.max(1, Math.floor(sockets));
  const { cell, gap, padX, padY } = FOUNDATION;
  return { width: n * cell + (n - 1) * gap + 2 * padX, height: cell + 2 * padY };
}

/**
 * The foundation under a barracks of `size` drawn at `seat`: centred under it, its top rule on the
 * barracks' ground line. Its casing is not included.
 */
export function foundationBox(seat: Point, size: number, sockets: number): Box {
  const k = foundationScale(size);
  const { width, height } = foundationSize(sockets);
  const y0 = seat.y + GROUND * (size / BUILDING.box);
  return { x0: seat.x - (width * k) / 2, y0, x1: seat.x + (width * k) / 2, y1: y0 + height * k };
}

/** The foundation's top left corner from the barracks' seat, at the 16 px icon (the sprites' origin). */
export function foundationOrigin(sockets: number): Point {
  return {
    x: -foundationSize(sockets).width / 2,
    y: GROUND * (BUILDING.ref / BUILDING.box),
  };
}

/** Socket `pos` (0 the left; fractional while the queue slides) of a foundation, from its top left, at the 16 px icon. */
export function socketAt(pos: number): Point {
  return { x: FOUNDATION.padX + pos * (FOUNDATION.cell + FOUNDATION.gap), y: FOUNDATION.padY };
}

/** The centres of `n` CP marks of the rally walks, in a row under the foundation, from the barracks' seat (16 px icon). */
export function markSeats(sockets: number, n: number): Point[] {
  const { size, pitch, gap } = FOUNDATION.marks;
  const o = foundationOrigin(sockets);
  const y = o.y + foundationSize(sockets).height + FOUNDATION.casing + gap + size / 2;
  const out: Point[] = [];
  for (let j = 0; j < n; j++) out.push({ x: (j - (n - 1) / 2) * pitch, y });
  return out;
}

/** What the piece covers when the barracks stands at `seat`: the icon, the foundation with its casing, the marks. */
export function pieceBoxes(seat: Point, size: number, sockets: number, marks: number): Box[] {
  const k = foundationScale(size);
  const f = foundationBox(seat, size, sockets);
  const c = FOUNDATION.casing * k;
  const out = [
    iconBox('barracks', seat, size),
    { x0: f.x0 - c, y0: f.y0, x1: f.x1 + c, y1: f.y1 + c },
  ];
  if (marks > 0) {
    const seats = markSeats(sockets, marks);
    const h = (FOUNDATION.marks.size / 2 + 0.5) * k;
    const first = seats[0];
    const last = seats[seats.length - 1];
    if (first !== undefined && last !== undefined) {
      out.push({
        x0: seat.x + first.x * k - h,
        y0: seat.y + first.y * k - h,
        x1: seat.x + last.x * k + h * 1.8,
        y1: seat.y + first.y * k + h,
      });
    }
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// --- The sockets ------------------------------------------------------------------------------------

/**
 * What a socket shows: `empty` a dark recess past the queue, `free` the same dashed (a free slot of
 * the selected city), `queued` a unit ordered (the owner's hatch), `active` the unit under way (its
 * colour sweeping over the hatch), `full` the unit made that waits for room.
 */
export type SocketKind = 'empty' | 'free' | 'queued' | 'active' | 'full';

/** What the snapshot says of a recruit queue, and whether the city is selected. */
export interface QueueState {
  /** Units in the queue, the one in production included (`recruit_queue`). */
  readonly count: number;
  /** Ticks of production of the first unit (`recruit_progress`). */
  readonly progress: number;
  /** Ticks per unit (`ruleset_public.recruit.unit_ticks`). */
  readonly unitTicks: number;
  /** The first unit is made and waits for a place (`recruit_waiting`, DEC-25, item 7). */
  readonly waiting: boolean;
  /** The sockets of the foundation (`recruit.queue_max`). */
  readonly sockets: number;
  readonly selected: boolean;
}

/** The sockets a foundation has: `queue_max`, or the queue when it is longer. */
export function socketCount(state: Pick<QueueState, 'count' | 'sockets'>): number {
  return Math.max(Math.floor(state.sockets), Math.floor(state.count), 1);
}

/** The kind of each socket, left to right. */
export function socketKinds(state: QueueState): SocketKind[] {
  const count = Math.max(0, Math.floor(state.count));
  const out: SocketKind[] = [];
  for (let j = 0; j < socketCount(state); j++) {
    if (j >= count) out.push(state.selected ? 'free' : 'empty');
    else if (j > 0) out.push('queued');
    else out.push(state.waiting ? 'full' : 'active');
  }
  return out;
}

/** The share of the unit under way that is made (0..1); 1 when it waits for room. */
export function activeShare(state: Pick<QueueState, 'progress' | 'unitTicks' | 'waiting'>): number {
  if (state.waiting) return 1;
  if (!(state.unitTicks > 0)) return 0;
  return clamp(state.progress / state.unitTicks, 0, 1);
}

/** The barracks stands on its foundation: the city recruits, or it is selected and may recruit. */
export function foundationOn(count: number, selected: boolean, queueMax: number): boolean {
  return count > 0 || (selected && queueMax > 0);
}

/**
 * The foundation's rim turns amber and dashed: the unit made waits for room (DEC-25, item 7), or a
 * fight in the city stops the production (item 9).
 */
export function foundationAlert(count: number, waiting: boolean, paused: boolean): boolean {
  return count > 0 && (waiting || paused);
}

/** Opacity of the pulsing amber rim: `pulse` is 0..1 (`beaconPulse`); with "less motion" it holds still. */
export function alertAlpha(pulse: number, reduced: boolean): number {
  return reduced ? 1 : FOUNDATION.alert.low + (1 - FOUNDATION.alert.low) * pulse;
}
