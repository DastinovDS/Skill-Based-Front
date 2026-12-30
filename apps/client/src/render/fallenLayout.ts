/**
 * When and where the fallen of a fight lie (#1110, ui-style 91, C Struck). Nothing shows until the fight is
 * decided; then one helmet a lost unit lies where it was hit, for a few seconds. Pure, no PixiJS.
 */
import { easeSettle } from '../theme/tokens.ts';
import type { Pose } from './linePlace.ts';
import type { Story } from './lineStory.ts';

/** Ticks (10 a second), all but the last two from the last shot of the fight. */
export const FALLEN = {
  since: 5,
  until: 50,
  /** They ease in and fade out this long. */
  in: 3.5,
  out: 3,
} as const;

/** The middles of two fallen are at least this far from each other, px at the scale 1 of a helmet. */
const APART = 11;
/** The steps aside: first back from the enemy and down, then the other ways round; px at scale 1. */
const ASIDE = [
  [-9, 8],
  [-9, -8],
  [9, 8],
  [9, -8],
] as const;

/** How much of the fallen of `s` shows at `t`, 0 to 1. Less motion: all of them or none. */
export function fallenAlpha(s: Story, t: number, reduced: boolean): number {
  if (s.lastShot === null || t >= s.cleared) return 0;
  const age = t - s.lastShot;
  if (age < FALLEN.since) return 0;
  if (reduced) return age < FALLEN.until ? 1 : 0;
  const goes = 1 - Math.min(1, Math.max(0, (age - FALLEN.until) / FALLEN.out));
  return easeSettle((age - FALLEN.since) / FALLEN.in) * goes;
}

/** Nothing of the fallen of `s` shows any more from `t` on, or nobody fell. */
export function fallenGone(s: Story, t: number): boolean {
  if (s.fallen.length === 0 || t >= s.cleared) return true;
  return s.lastShot !== null && t >= s.lastShot + FALLEN.until + FALLEN.out;
}

/**
 * A reinforcement takes the place of who fell before it and may be hit there too: the later one lies a
 * step aside, so every lost unit can be counted. `poses`: in the order they fell.
 */
export function layApart(poses: readonly Pose[]): Pose[] {
  const out: Pose[] = [];
  for (const p of poses) {
    const free = (x: number, y: number): boolean =>
      out.every((q) => Math.hypot(q.x - x, q.y - y) >= APART * p.s);
    let at = p;
    for (let i = 0; !free(at.x, at.y) && i < 3 * ASIDE.length; i++) {
      const [dx, dy] = ASIDE[i % ASIDE.length] as (typeof ASIDE)[number];
      const n = (1 + Math.floor(i / ASIDE.length)) * p.s;
      at = { ...p, x: p.x + Math.sign(p.face || 1) * dx * n, y: p.y + dy * n };
    }
    out.push(at);
  }
  return out;
}
