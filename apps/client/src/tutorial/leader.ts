/**
 * The leader of a card (`docs/design/tutorial.md`, section 8): the ruled line from the plate's point
 * nearest to the target to the target's edge, and the signs it runs through. Where the card stands:
 * `cardPlace.ts`. Plain functions, client px.
 */

/** A rectangle [x0, y0, x1, y1]. */
export type Rect = readonly [number, number, number, number];

/** A target: a circle (a place, a group, a menu item) or a box (a HUD piece). */
export type Target =
  | { readonly kind: 'circle'; readonly x: number; readonly y: number; readonly r: number }
  | {
      readonly kind: 'box';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    };

export function centreOf(t: Target): { x: number; y: number } {
  return t.kind === 'circle' ? { x: t.x, y: t.y } : { x: t.x + t.w / 2, y: t.y + t.h / 2 };
}

/** The area a target keeps clear of the card (its mark around it). */
export function targetRect(t: Target): Rect {
  if (t.kind === 'circle') {
    const r = t.r + 26;
    return [t.x - r, t.y - r, t.x + r, t.y + r];
  }
  return [t.x - 14, t.y - 14, t.x + t.w + 14, t.y + t.h + 14];
}

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

export interface Placement {
  readonly x: number;
  readonly y: number;
}

/** The plate at `at` of `size` covers some of `boxes`. */
export function covers(
  at: Placement,
  size: { readonly w: number; readonly h: number },
  boxes: readonly Rect[],
): boolean {
  const r: Rect = [at.x, at.y, at.x + size.w, at.y + size.h];
  return boxes.some((b) => overlap(r, b) > 0);
}

/** The segment from `a` to `b` runs through `box`. */
function through(a: Placement, b: Placement, box: Rect): boolean {
  let lo = 0;
  let hi = 1;
  for (const [from, d, min, max] of [
    [a.x, b.x - a.x, box[0], box[2]],
    [a.y, b.y - a.y, box[1], box[3]],
  ] as const) {
    if (d === 0) {
      if (from <= min || from >= max) return false;
      continue;
    }
    const [t0, t1] = [(min - from) / d, (max - from) / d];
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return lo < hi;
}

/** How many of `signs` the leader of the plate at `at` runs through. */
export function crossings(
  target: Target,
  at: Placement,
  size: { readonly w: number; readonly h: number },
  signs: readonly Rect[],
): number {
  const { from, to } = leaderLine(target, at, size);
  return signs.filter((box) => through(from, to, box)).length;
}

/** The leader from the plate at `at` (size `size`) to the target: its two ends. */
export function leaderLine(
  target: Target,
  at: Placement,
  size: { readonly w: number; readonly h: number },
): { readonly from: Placement; readonly to: Placement } {
  const { x: cx, y: cy } = centreOf(target);
  const ex = Math.min(at.x + size.w, Math.max(at.x, cx));
  const ey = Math.min(at.y + size.h, Math.max(at.y, cy));
  let fx: number;
  let fy: number;
  if (target.kind === 'circle') {
    const a = Math.atan2(ey - cy, ex - cx);
    fx = cx + Math.cos(a) * (target.r + 16);
    fy = cy + Math.sin(a) * (target.r + 16);
  } else {
    fx = Math.min(target.x + target.w + 7, Math.max(target.x - 7, ex));
    fy = Math.min(target.y + target.h + 7, Math.max(target.y - 7, ey));
  }
  return { from: { x: ex, y: ey }, to: { x: fx, y: fy } };
}
