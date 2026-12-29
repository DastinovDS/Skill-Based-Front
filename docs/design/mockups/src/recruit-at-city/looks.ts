/**
 * The chosen look, "Steps" above the city: the unit under way in front, the queued ones on steps behind
 * it. Every helmet has the same size: the familiar helmet is not reshaped (ui-style.md, section 23).
 */

/** Where a helmet of the stack stands, in widths of a helmet from the middle of the front one. */
export interface Stand {
  readonly x: number;
  readonly y: number;
}

export const STEPS = {
  /** The width of a helmet and the way from the capacity ring to it, css px at the normal zoom. */
  size: 30,
  gap: 9,
  /** From one helmet of the stack to the next one, in widths. */
  step: { x: 0.42, y: -0.27 },
  /** The stack at the ring while the city fights: its size against the full one, a row, two bars. */
  fight: { size: 0.733, step: 0.59, gap: 2 },
} as const;

/** The `j`-th helmet behind the front one; `side`: 1 the stack leans to the right, -1 to the left. */
export const stepAt = (j: number, side: number): Stand => ({ x: STEPS.step.x * j * side, y: STEPS.step.y * j });

/** The width of a helmet at a zoom: it grows and shrinks less than the map does. */
export const sizeAt = (zoom: number): number => STEPS.size * Math.min(1.3, Math.max(0.84, zoom ** 0.42));
export const gapAt = (zoom: number): number => STEPS.gap * Math.min(1.7, Math.max(0.62, zoom));
