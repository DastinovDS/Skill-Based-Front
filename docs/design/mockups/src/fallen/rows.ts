/**
 * Where the fallen of a fight are laid aside: a short row per side, level on the screen, beside its own
 * line and off names, cities, signs and the line-up. Found once, when the first unit of the side falls.
 */
import { ringRadius } from '@client/render/cityLayout.ts';
import { footprint, type Field, type Pt } from '../fight-line-up/ground.ts';
import type { LineView } from '../fight-line-up/lineView.ts';
import { look, WATER, type Box } from '../fight-line-up/look.ts';
import type { Side, Story, Unit } from '../fight-line-up/story.ts';

/** From helmet to helmet, from row to row, css px at scale 1: they overlap like coins laid out to be counted. */
const PITCH = 13.5;
const NEXT = 16;
const FIVE = 5;

interface Inside {
  origin(s: Story): Pt;
  outer(s: Story): Side;
  field(s: Story, epoch: number): Field;
  blocks(s: Story, epoch: number): (Box & { w: number })[];
  homes(s: Story): Set<number>;
  radiusOf(node: number): number;
}

/** The place of a row: its first helmet, css px from the place of the fight, and the ground it may fill. */
export interface Row {
  readonly x: number;
  readonly y: number;
  readonly k: number;
  /** 1: it grows to the right, -1 to the left. */
  readonly way: number;
  readonly box: Box;
  /** The tick the first of the side fell. */
  readonly since: number;
}

export const spotOf = (r: Row, n: number): Pt => ({ x: r.x + r.way * (n % FIVE) * PITCH * r.k, y: r.y + Math.floor(n / FIVE) * NEXT * r.k });

/** `taken`: the rows that lie already, css px of the map. */
export function rowOf(view: LineView, s: Story, side: Side, first: Unit, zoom: number, taken: readonly Box[]): Row {
  const lines = view as unknown as Inside;
  const o = lines.origin(s);
  const outer = lines.outer(s);
  const home = lines.homes(s);
  const t = first.fell as number;
  const epoch = Math.max(0, s.epochs.filter((e) => e.t <= t).length - 1);
  const f = lines.field(s, epoch);
  const e = s.epochs[epoch];
  const spots = footprint(f, [e?.places[(1 - outer) as Side] ?? [], e?.places[outer] ?? []]);
  const mid = (mine: boolean): Pt => {
    const list = spots.filter((p) => (p.outer === (side === outer)) === mine);
    return { x: list.reduce((n, p) => n + p.x, 0) / Math.max(1, list.length), y: list.reduce((n, p) => n + p.y, 0) / Math.max(1, list.length) };
  };
  const [a, b] = [mid(true), mid(false)];
  // Room for a whole row of the side as it stands now: nobody knows yet how many will fall.
  const size = Math.min(FIVE, Math.max(3, s.units.filter((u) => u.side === side && u.born <= t).length));
  const hw = (((size - 1) * PITCH) / 2 + 11) * f.k;
  const hh = 9 * f.k;
  const local = (q: Box): Box => ({ x0: q.x0 - o.x, x1: q.x1 - o.x, y0: q.y0 - o.y, y1: q.y1 - o.y });
  const blocks = [
    ...lines.blocks(s, epoch).map((q) => ({ ...local(q), w: q.w })),
    ...spots.map((p) => ({ x0: p.x - p.half - 3, x1: p.x + p.half + 3, y0: p.y - p.half * 1.4, y1: p.y + p.half, w: 4 })),
    ...taken.map((q) => ({ x0: q.x0 - o.x - 6, x1: q.x1 - o.x + 6, y0: q.y0 - o.y - 4, y1: q.y1 - o.y + 4, w: 6 })),
  ].filter((q) => q.x1 > -260 && q.x0 < 260 && q.y1 > -260 && q.y0 < 260);
  const ring = s.node === null ? 0 : (ringRadius(lines.radiusOf(s.node)) + 5) * zoom;
  const ours = look.land((a.x + o.x) / zoom, (a.y + o.y) / zoom);
  const cost = (x: number, y: number): number => {
    let sum = 0;
    for (const q of blocks) {
      const dx = Math.min(x + hw, q.x1) - Math.max(x - hw, q.x0);
      const dy = Math.min(y + hh, q.y1) - Math.max(y - hh, q.y0);
      if (dx > 0 && dy > 0) sum += dx * dy * q.w;
    }
    const near = Math.hypot(Math.max(0, Math.abs(x) - hw), Math.max(0, Math.abs(y) - hh));
    if (near < ring) sum += (ring - near) * 60;
    for (const [dx, dy] of [[-hw, -hh], [0, -hh], [hw, -hh], [-hw, hh], [0, hh], [hw, hh]] as const) {
      const land = look.land((x + dx + o.x) / zoom, (y + dy + o.y) / zoom);
      if (land === WATER) sum += 220;
      else if (land !== null && !home.has(land)) sum += 60;
      else if (land !== ours) sum += 25;
    }
    return sum;
  };
  let best: Pt = a;
  let least = Infinity;
  for (let r = 20; r <= 130; r += 7)
    for (let i = 0; i < 32; i++) {
      const x = a.x + Math.cos((i * Math.PI) / 16) * r;
      const y = a.y + Math.sin((i * Math.PI) / 16) * r;
      // On its own side of the fight.
      const c = r * 2.2 + Math.max(0, r - Math.hypot(x - b.x, y - b.y)) * 6;
      if (c >= least) continue;
      const all = c + cost(x, y);
      if (all < least) {
        least = all;
        best = { x, y };
      }
    }
  // The first lies on the side of the middle of the fight, the row grows away from it.
  const way = best.x >= (a.x + b.x) / 2 ? 1 : -1;
  return {
    x: best.x - (way * ((size - 1) * PITCH * f.k)) / 2,
    y: best.y,
    k: f.k,
    way,
    box: { x0: o.x + best.x - hw, x1: o.x + best.x + hw, y0: o.y + best.y - hh, y1: o.y + best.y + hh },
    since: t,
  };
}
