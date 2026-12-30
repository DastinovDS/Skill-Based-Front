/** The looks of a road between two places of one owner. Buffer roads and roads in fog are the client's. */
import { GraphicsContext } from 'pixi.js';
import { BG, ROAD_LANE, ROAD_OWN } from '@client/render/style.ts';

export type RoadId = 'today' | 'A' | 'B' | 'C';
export const road: { v: RoadId } = { v: 'today' };

/** What a look draws along x from 0 to `length`, world units: what lies under every road, and what over it. */
interface RoadLook {
  under(g: GraphicsContext, length: number, color: number): void;
  over?(g: GraphicsContext, length: number, color: number): void;
}

const bar = (g: GraphicsContext, length: number, y: number, width: number, color: number, alpha: number): GraphicsContext =>
  g.rect(0, y - width / 2, length, width).fill({ color, alpha });

export const LOOKS: Readonly<Record<RoadId, RoadLook>> = {
  today: {
    under: (g, l, c) => bar(g, l, 0, ROAD_LANE.width + ROAD_OWN.casing, c, ROAD_OWN.bandAlpha),
    over: (g, l) => bar(g, l, 0, ROAD_LANE.width, ROAD_OWN.lane, ROAD_OWN.laneAlpha),
  },
  // Two rules of the player's colour and between them the dark bed the charges travel in.
  A: {
    under: (g, l) => bar(g, l, 0, 6.8, BG, 0.55),
    over: (g, l, c) => bar(bar(g, l, -2.4, 1.2, c, 0.8), l, 2.4, 1.2, c, 0.8),
  },
  // An inlay: a deep tone of the colour between two dark cuts, no light in it.
  B: {
    under: (g, l) => bar(g, l, 0, 6.4, BG, 0.75),
    over: (g, l, c) => bar(g, l, 0, 3.4, c, 0.62),
  },
  // The road of the map: the grey of a buffer road, but whole.
  C: {
    under: (g, l) => bar(g, l, 0, 5.6, BG, 0.45),
    over: (g, l) => bar(g, l, 0, 2, 0xaab2bd, 0.75),
  },
};
