/**
 * What the chapter select shows of a chapter's map (docs/design/ui-style.md, section 95). A crop
 * never leaves the map: `fitBox` widens it to the shape of its card and then slides it back inside.
 * `crops.test.ts` checks that no place is cut by the edge of a card.
 */
import type { ChapterId } from '../../protocol.gen.ts';

export interface Crop {
  /** World units: x0, y0, x1, y1. */
  readonly box: readonly [number, number, number, number];
  /** The places the goals name: ringed. */
  readonly goals: readonly string[];
}

export const CROPS: Readonly<Record<ChapterId, Crop>> = {
  units: { box: [50, 40, 900, 570], goals: ['Ashford', 'Elmstead', 'Fordham'] },
  economy: { box: [90, 80, 960, 580], goals: ['Coldwell', 'Westmarch'] },
  building: { box: [70, 80, 900, 630], goals: ['Millbrook', 'Fernhill'] },
  attack: { box: [80, 120, 1120, 600], goals: ['Ashwood', 'Stormcrown'] },
  defence: { box: [60, 100, 950, 650], goals: ['Flatford'] },
  'group-orders': { box: [90, 0, 1110, 700], goals: ['Ashwood'] },
  'supply-distribution': { box: [80, 160, 930, 640], goals: ['Ashwood'] },
};

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The part of a `width` x `height` map a card of this aspect (width / height) shows. */
export function fitBox(crop: Crop['box'], aspect: number, width: number, height: number): Box {
  const [x0, y0, x1, y1] = crop;
  let w = Math.max(x1 - x0, (y1 - y0) * aspect);
  let h = w / aspect;
  if (w > width) {
    w = width;
    h = width / aspect;
  }
  if (h > height) {
    h = height;
    w = height * aspect;
  }
  const inside = (at: number, size: number, whole: number): number =>
    Math.min(Math.max(0, at), whole - size);
  return {
    x: inside((x0 + x1 - w) / 2, w, width),
    y: inside((y0 + y1 - h) / 2, h, height),
    w,
    h,
  };
}
