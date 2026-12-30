import { Graphics } from 'pixi.js';
import type { MapFile } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import { patternMarks } from './patternLayout.ts';
import { INK, PATTERN_GROUND } from './style.ts';

/**
 * The ground of the terrain map mode: a muted colour per area and the ink marks of its terrain, one
 * Graphics drawn once. `convex`: the areas are Voronoi cells, without water (no geography).
 */
export function drawPatternGround(
  map: MapFile,
  cells: readonly (readonly Point[])[],
  convex: boolean,
): Graphics {
  const g = new Graphics({ label: 'pattern-ground' });
  const { water, shore, fill, rule, border, dot, fir, hatch } = PATTERN_GROUND;
  const { width, height } = map.meta;
  g.rect(0, 0, width, height).fill(convex ? shore : water);
  if (!convex) {
    for (let y = rule.step / 2; y < height; y += rule.step) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: rule.width, color: INK, alpha: rule.alpha });
  }
  map.nodes.forEach((node, i) => {
    const cell = cells[i];
    if (cell === undefined || cell.length === 0) return;
    g.poly([...cell])
      .fill(fill[node.terrain])
      .stroke({ width: border.width, color: shore, alpha: border.alpha });
    const marks = patternMarks(cell, node.terrain, convex);
    for (const at of marks.dots) g.circle(at.x, at.y, dot.radius);
    if (marks.dots.length > 0) g.fill({ color: INK, alpha: dot.alpha });
    // A fir: a trunk and two pairs of falling branches.
    for (const { x, y } of marks.firs) {
      g.moveTo(x, y - 5).lineTo(x, y + 4);
      g.moveTo(x - 2.4, y - 0.6)
        .lineTo(x, y - 4)
        .lineTo(x + 2.4, y - 0.6);
      g.moveTo(x - 3.6, y + 3)
        .lineTo(x, y - 0.8)
        .lineTo(x + 3.6, y + 3);
    }
    if (marks.firs.length > 0) g.stroke({ width: fir.width, color: INK, alpha: fir.alpha });
    for (const [p, q] of marks.hatches) g.moveTo(p.x, p.y).lineTo(q.x, q.y);
    if (marks.hatches.length > 0) g.stroke({ width: hatch.width, color: INK, alpha: hatch.alpha });
  });
  return g;
}
