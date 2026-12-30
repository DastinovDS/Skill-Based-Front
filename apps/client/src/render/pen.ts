/**
 * What the shapes shared by the match and the picture behind the menu are drawn with: the few commands of
 * a PixiJS `Graphics` they need. The match hands a `Graphics`, the picture a 2D canvas behind the same
 * commands (`app/canvasPen.ts`), so a look is written once. Types only, no PixiJS.
 */
interface Stroke {
  readonly width: number;
  readonly color: number;
  readonly alpha?: number;
  readonly cap?: 'butt' | 'round' | 'square';
  readonly join?: 'miter' | 'round' | 'bevel';
}

export interface Pen {
  moveTo(x: number, y: number): Pen;
  lineTo(x: number, y: number): Pen;
  arc(x: number, y: number, r: number, from: number, to: number, back?: boolean): Pen;
  /** An outline `x, y, x, y...`, closed unless `close` is false. */
  poly(points: number[], close?: boolean): Pen;
  /** Inks the outline so far; the next command after a `fill` or a `stroke` starts another one. */
  fill(color: number): Pen;
  stroke(style: Stroke): Pen;
}

/** A line is never thinner than one pixel of what it is drawn on. */
export type Hair = (width: number) => number;
