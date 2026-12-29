/**
 * A build at work on the map (#1078, C "Hammer", ui-style 82; mockup
 * `docs/design/mockups/build-by-name.html`): the owed charges stand in a row over the roof until all
 * are paid; then a hammer strikes once a second and the wall grows by a course with each stroke; the
 * last stroke is the finish.
 *
 * Driven only by the server: `owed` and `done_tick` of the snapshot. Every movement here is a function of
 * the render tick (the strokes, the breathing charge) or of its age in ms (the finish, a stop), so a pause
 * holds the hammer, a replay runs it at its own speed, and a page opened in the middle of a build shows
 * the course it has reached. Pure functions, no PixiJS.
 */
import { easeEngrave, easeSettle } from '../theme/tokens.ts';
import type { BuildingKind } from './buildingLayout.ts';
import { cornerBounds, solidCorners } from './cutPath.ts';
import { BUILD_WORK, BUILDING } from './style.ts';
import { CUT_SOLIDS } from '../theme/cutIcons.ts';

const clamp = (v: number): number => Math.min(1, Math.max(0, v));

/** What the hammer and the wall show at a moment of the build time. */
export interface StrikeShow {
  /** 0..1 of the wall that is solid: a course a stroke, never the whole wall before the last stroke. */
  readonly laid: number;
  /** The hammer from its rest on the work, 0, to its highest, 1. */
  readonly lift: number;
  /** 0..1 of the sparks of the stroke that just landed; `null`: none. */
  readonly sparks: number | null;
}

/** The strokes of a build of `total` ticks: one a second, at least one. */
export function strokesOf(total: number, tickHz: number): number {
  return tickHz > 0 ? Math.max(1, Math.round((total * 1000) / (tickHz * BUILD_WORK.beatMs))) : 1;
}

/**
 * The hammer at the share `time` (0..1) of a build of `strokes` strokes. A stroke lands at the end of
 * each beat, so `n` beats on the wall is `n` courses high, and the last stroke lands as the building
 * is done. Under "less motion" (`reduced`) the hammer stands raised and the courses come at once.
 */
export function strikeShow(time: number, strokes: number, reduced: boolean): StrikeShow {
  const { strike, hammer } = BUILD_WORK;
  // The render tick is a sum of fractions: a beat that is a hair short of whole has landed.
  const beat = clamp(time) * strokes + 1e-6;
  const landed = Math.min(strokes, Math.floor(beat));
  if (reduced) return { laid: landed / strokes, lift: hammer.still, sparks: null };
  const f = Math.max(0, beat - landed);
  const laid = landed === 0 ? 0 : (landed - 1 + easeSettle(f / strike.rise)) / strokes;
  let lift = 0;
  if (f >= strike.rest) {
    lift =
      f < strike.lifted
        ? easeEngrave((f - strike.rest) / (strike.lifted - strike.rest))
        : 1 - clamp((f - strike.falls) / (1 - strike.falls)) ** 2.2;
  }
  return { laid, lift, sparks: landed > 0 && f < strike.sparks ? f / strike.sparks : null };
}

/** The angle of the hammer (radians, up from level) at `lift`. */
export function hammerAngle(lift: number): number {
  return BUILD_WORK.hammer.down + BUILD_WORK.hammer.swing * lift;
}

/** How strong the dot in the next charge due is at the render `tick`: a slow breath, steady under "less motion". */
export function dueAlpha(tick: number, tickHz: number, reduced: boolean): number {
  const { low, high, still, periodMs } = BUILD_WORK.charges.due;
  if (reduced || tickHz <= 0) return still;
  const phase = (tick * 1000) / (tickHz * periodMs);
  return low + (high - low) * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase));
}

/** The finish `ageMs` after the last stroke. */
export interface FinishShow {
  /** The size of the building, css px: from the size of a build to its usual one. */
  readonly size: number;
  /** The alpha of the ivory flash over it. */
  readonly flash: number;
  /** 0..1 of the burst round it; `null`: none. */
  readonly burst: number | null;
}

/** `null` once the building stands as every other one; under "less motion" at once. */
export function finishShow(ageMs: number, reduced: boolean): FinishShow | null {
  const { shrinkMs, flash, flashMs, burstMs } = BUILD_WORK.finish;
  if (reduced || ageMs >= Math.max(shrinkMs, flashMs, burstMs)) return null;
  const age = Math.max(0, ageMs);
  return {
    size: BUILD_WORK.size + (BUILDING.size - BUILD_WORK.size) * easeEngrave(age / shrinkMs),
    flash: flash * (1 - clamp(age / flashMs)),
    burst: age < burstMs ? age / burstMs : null,
  };
}

/** A build stopped by a capture, `ageMs` after it: how faint it is and how far it sank, px; `null`: gone. */
export function stopShow(ageMs: number, reduced: boolean): { alpha: number; sink: number } | null {
  const { ms, sink, still } = BUILD_WORK.stop;
  if (ageMs >= ms) return null;
  const q = reduced ? still : clamp(ageMs / ms);
  return { alpha: 1 - q, sink: sink * q * q };
}

/** Rows the solid of a building is measured in. */
const ROWS = 96;

/** The part of the solid of `kind` below each row, 0..1, from the ground up. */
function areaBelow(kind: BuildingKind): number[] {
  const solid = solidCorners(CUT_SOLIDS[kind] ?? '');
  const { y, height } = cornerBounds(solid);
  const step = height / ROWS;
  const below = [0];
  for (let i = 0; i < ROWS; i++) {
    const at = y + height - (i + 0.5) * step;
    const xs: number[] = [];
    solid.forEach((p, j) => {
      const q = solid[(j + 1) % solid.length] ?? p;
      if (p.y > at !== q.y > at) xs.push(p.x + ((at - p.y) * (q.x - p.x)) / (q.y - p.y));
    });
    xs.sort((a, b) => a - b);
    let width = 0;
    for (let k = 0; k + 1 < xs.length; k += 2) width += (xs[k + 1] ?? 0) - (xs[k] ?? 0);
    below.push((below[i] ?? 0) + width * step);
  }
  const all = below[ROWS] ?? 1;
  return below.map((v) => v / all);
}

const HEIGHT: Readonly<Record<BuildingKind, number>> = {
  barracks: cornerBounds(solidCorners(CUT_SOLIDS.barracks ?? '')).height,
  factory: cornerBounds(solidCorners(CUT_SOLIDS.factory ?? '')).height,
};

const BELOW: Readonly<Record<BuildingKind, readonly number[]>> = {
  barracks: areaBelow('barracks'),
  factory: areaBelow('factory'),
};

/**
 * How high the wall stands when the share `laid` of it is solid, px of the icon box from the ground: by
 * area, so the thin chimney of the factory does not take a quarter of the time.
 */
export function wallHeight(kind: BuildingKind, laid: number): number {
  const below = BELOW[kind];
  const height = HEIGHT[kind];
  const share = clamp(laid);
  const row = below.findIndex((v) => v >= share);
  if (row <= 0) return row < 0 ? height : 0;
  const [a, b] = [below[row - 1] ?? 0, below[row] ?? 1];
  return ((row - 1 + (share - a) / (b - a)) * height) / ROWS;
}
