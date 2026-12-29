/**
 * Geometry and numbers of the ring around the own capital at the start (ui-style U4), and the scale of
 * a badge that keeps its size on screen. Pure: the views only draw them.
 */

/** The badge counter-scales with the camera so it stays readable zoomed out, within these bounds. */
export const BADGE_SCALE = { min: 0.7, max: 2.2 } as const;

/** The ring around the capital pulses between 1 and `grow` times its base radius. */
export const BEACON = { gap: 12, width: 3, grow: 0.18, periodMs: 800, outerWidth: 1.5 } as const;

/** The scale of a badge at camera scale `camera`: constant on screen within the bounds. */
export function badgeScale(camera: number): number {
  const wanted = camera > 0 ? 1 / camera : BADGE_SCALE.max;
  return Math.min(BADGE_SCALE.max, Math.max(BADGE_SCALE.min, wanted));
}

/** The pulse of the beacon ring at `nowMs`: 0..1 (a constant 0 for "less motion"). */
export function beaconPulse(nowMs: number, reduced: boolean): number {
  if (reduced) return 0;
  const phase = (nowMs % BEACON.periodMs) / BEACON.periodMs;
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
}
