// The crops of the chapter maps (docs/design/ui-style.md, section 95): inside the map, no place cut.
import { describe, expect, it } from 'vitest';
import { CHAPTER_IDS, chapterMap, chapterOf } from '../../tutorial/chapters.ts';
import { CROPS, fitBox } from './crops.ts';

/** The cards: the large form, a phone, a tablet, a phone held sideways. */
const CARDS = [
  [424, 288],
  [340, 198],
  [340, 189],
  [310, 172],
  [560, 326],
  [280, 181],
  [228, 147],
] as const;

describe('fitBox', () => {
  it('widens a crop to the shape of its card and slides it back into the map', () => {
    expect(fitBox([0, 0, 400, 100], 2, 1200, 700)).toEqual({ x: 0, y: 0, w: 400, h: 200 });
    expect(fitBox([1000, 500, 1200, 700], 2, 1200, 700)).toEqual({
      x: 800,
      y: 500,
      w: 400,
      h: 200,
    });
  });

  it('never shows more than the map', () => {
    expect(fitBox([0, 0, 1200, 700], 1, 1200, 700)).toEqual({ x: 250, y: 0, w: 700, h: 700 });
  });
});

describe('CROPS', () => {
  it.each(CHAPTER_IDS)('%s: on every card', (id) => {
    const world = chapterMap(chapterOf(id));
    const crop = CROPS[id];
    for (const goal of crop.goals) expect(world.nodes.map((n) => n.name)).toContain(goal);
    for (const [width, height] of CARDS) {
      const { x, y, w, h } = fitBox(crop.box, width / height, 1200, 700);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(1200 + 1e-6);
      expect(y + h).toBeLessThanOrEqual(700 + 1e-6);
      const cut = world.nodes.filter((node) => {
        const goal = crop.goals.includes(node.name);
        const size = node.capital_of !== null ? 11 : node.kind === 'province' ? 5 : 8.5;
        const r = ((size + (goal ? 9 : 4)) * w) / width;
        const gap = Math.min(node.x - x, x + w - node.x, node.y - y, y + h - node.y);
        return gap < r && (gap > -r || goal);
      });
      expect(cut.map((node) => `${node.name} at ${String(width)}`)).toEqual([]);
    }
  });
});
