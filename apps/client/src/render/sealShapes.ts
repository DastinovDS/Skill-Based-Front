/** The seal of a time on the map: the ruled disc and its hourglass (#627, #896, #1207, ui-style 99). */
import type { Graphics } from 'pixi.js';
import type { Point } from './camera.ts';
import { CASING, DARK_PLATE, GROUP_ORDER, INK } from './style.ts';

/** The disc of a time, of radius `r`: a casing, a dark plate, one ink rule (dashed: a preview). */
export function sealDisc(g: Graphics, at: Point, r: number, dashed: boolean, alpha = 1): void {
  const D = GROUP_ORDER.disc;
  const k = r / GROUP_ORDER.arrival.disc;
  g.circle(at.x, at.y, r + D.casing * k).fill({ color: CASING, alpha });
  g.circle(at.x, at.y, r).fill({ color: DARK_PLATE, alpha: D.fillAlpha * alpha });
  const rim = r - 0.5 * k;
  if (!dashed) {
    g.circle(at.x, at.y, rim).stroke({ width: D.rim * k, color: INK, alpha: D.rimAlpha * alpha });
    return;
  }
  // Before the click: a dashed rim, half dash half gap, a little bolder than the solid one.
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    g.moveTo(at.x + rim * Math.cos(a0), at.y + rim * Math.sin(a0)).arc(
      at.x,
      at.y,
      rim,
      a0,
      a0 + Math.PI / n,
    );
  }
  g.stroke({ width: 1.6 * D.rim * k, color: INK, alpha });
}

/** An engraved hourglass `size` tall round `at`: two triangles, the sand in `color` (`share` of it on top). */
export function drawHourglass(
  g: Graphics,
  at: Point,
  size: number,
  share: number,
  color: number,
): void {
  const k = size / 16;
  const P = (x: number, y: number): [number, number] => [at.x + x * k, at.y + y * k];
  const top = [...P(-5, -7), ...P(5, -7), ...P(0, 0)];
  const bottom = [...P(0, 0), ...P(5, 7), ...P(-5, 7)];
  g.poly(top).fill(DARK_PLATE);
  g.poly(bottom).fill(DARK_PLATE);
  const sh = Math.min(1, Math.max(0, share));
  if (sh > 0) g.poly([...P(-5 * sh, -7 * sh), ...P(5 * sh, -7 * sh), ...P(0, 0)]).fill(color);
  if (sh < 1)
    g.poly([...P(-5 * sh, 7 * sh), ...P(5 * sh, 7 * sh), ...P(5, 7), ...P(-5, 7)]).fill(color);
  g.poly(top).stroke({ width: 1.2 * k, color: INK, join: 'round' });
  g.poly(bottom).stroke({ width: 1.2 * k, color: INK, join: 'round' });
  g.moveTo(...P(-6.5, -7.6))
    .lineTo(...P(6.5, -7.6))
    .moveTo(...P(-6.5, 7.6))
    .lineTo(...P(6.5, 7.6))
    .stroke({ width: 1.8 * k, color: INK });
}
