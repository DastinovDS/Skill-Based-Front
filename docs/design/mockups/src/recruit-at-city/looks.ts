/**
 * The chosen look, "Steps" above the city: the unit under way in front, the queued ones on steps behind
 * it. Every helmet has the same size: the familiar helmet is not reshaped (ui-style.md, section 23).
 */

/** Where a helmet of the stack stands, in widths of a helmet from the middle of the front one. */
export interface Stand {
  readonly x: number;
  readonly y: number;
}

/** What goes with the width of a helmet; css px at the normal zoom, if nothing else is said. */
export interface Look {
  /** The way from the capacity ring to the helmet. */
  readonly gap: number;
  /** From one helmet of the stack to the next one, in widths: as much of the queued one stays in sight. */
  readonly step: Stand;
  /** The width of the lining against the shell: the dark line between the two keeps about 2 px. */
  readonly lining: number;
  /** The dotted outline: a dot, the gap after it. */
  readonly dash: number;
  readonly space: number;
}

/** The width of a helmet, css px at the normal zoom (the owner, 2026-12-29). */
export const SIZE = 27;
export const LOOK: Look = { gap: 8.5, step: { x: 0.44, y: -0.28 }, lining: 0.72, dash: 2.3, space: 1.9 };

/**
 * The stack at the ring while the city fights: a row, two bars. Its helmets shrink only this far: the
 * grey parts in place are counted with doubt at this width already.
 */
export const FIGHT = { size: 22, step: 0.59, gap: 2 } as const;

/** The `j`-th helmet behind the front one; `side`: 1 the stack leans to the right, -1 to the left. */
export const stepAt = (j: number, side: number): Stand => {
  const { step } = LOOK;
  return { x: step.x * j * side, y: step.y * j };
};

/** A helmet grows and shrinks less than the map does. */
const grown = (zoom: number): number => Math.min(1.3, Math.max(0.84, zoom ** 0.42));
/** The width of a helmet at a zoom, and in a fight. */
export const sizeAt = (zoom: number): number => SIZE * grown(zoom);
export const fightSizeAt = (zoom: number): number => FIGHT.size * grown(zoom);
export const gapAt = (zoom: number): number => LOOK.gap * Math.min(1.7, Math.max(0.62, zoom));
