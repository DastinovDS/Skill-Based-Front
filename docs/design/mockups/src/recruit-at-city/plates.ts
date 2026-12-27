/**
 * The helmet as three plates that slide out from under each other like a fan, one a second. The pivot
 * lies well under the brim, so a plate is a piece of armour with its own bit of the brim, not a triangle;
 * the cuts give the three plates about the same area, so what is seen is what is made.
 */
import { DARK_PLATE, CASING } from '@client/render/style.ts';
import { hatchAcross } from '@client/render/pieceShapes.ts';
import type { Point } from '@client/units/helmet.ts';
import { HATCHES, look as fightLook } from '../fight-line-up/look.ts';
import { BAND, DOME, LOOP, mixColor, STRAP, type Line, type Pen } from './pen.ts';

export const PLATES = 3;
/** Where the plates turn, in the helmet's own units (100 wide, round its middle). */
const PIVOT: Point = { x: -5, y: 52 };
/** From the pivot to the middle of a seam: a shift along the fan in place of a turn. */
const REACH = 60;
/**
 * The inside of a plate while the unit is made: between an empty place (dark) and a charge (the solid
 * colour), or an empty place is counted as a plate. The finished unit has the plain spent look.
 */
const LIT = { ground: 0.38, rule: 0.56 } as const;
/** The share of its second a plate slides; the rest it lies in its place. */
const SLIDE = 0.8;

/** `n . (p - PIVOT) >= 0` */
type Plane = Point;
const side = (p: Point, n: Plane): number => (p.x - PIVOT.x) * n.x + (p.y - PIVOT.y) * n.y;
const cross = (p: Point, q: Point, n: Plane): Point => {
  const [a, b] = [side(p, n), side(q, n)];
  const t = a / (a - b);
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
};
/** What lies forward of the angle `a` (0: straight up, to the front positive), or behind it. */
const after = (a: number): Plane => ({ x: Math.cos(a), y: Math.sin(a) });
const before = (a: number): Plane => ({ x: -Math.cos(a), y: -Math.sin(a) });

function cutShape(shape: Line, planes: readonly Plane[]): Point[] {
  let out = [...shape];
  for (const n of planes) {
    const next: Point[] = [];
    out.forEach((p, i) => {
      const q = out[(i + 1) % out.length] as Point;
      if (side(p, n) >= 0) next.push(p);
      if (side(p, n) >= 0 !== side(q, n) >= 0) next.push(cross(p, q, n));
    });
    out = next;
  }
  return out;
}

function cutLine(line: Line, planes: readonly Plane[]): Point[][] {
  let parts: Point[][] = [[...line]];
  for (const n of planes) {
    parts = parts.flatMap((l) => {
      const out: Point[][] = [];
      let run: Point[] = [];
      l.forEach((p, i) => {
        const q = l[i + 1];
        if (side(p, n) >= 0) run.push(p);
        if (q !== undefined && side(p, n) >= 0 !== side(q, n) >= 0) {
          run.push(cross(p, q, n));
          if (side(p, n) >= 0) {
            out.push(run);
            run = [];
          }
        }
      });
      if (run.length > 1) out.push(run);
      return out;
    });
  }
  return parts.filter((l) => l.length > 1);
}

const area = (s: Line): number => Math.abs(s.reduce((sum, p, i) => sum + p.x * (s[(i + 1) % s.length] as Point).y - (s[(i + 1) % s.length] as Point).x * p.y, 0)) / 2;
const angles = DOME.map((p) => Math.atan2(p.x - PIVOT.x, PIVOT.y - p.y));
const FROM = Math.min(...angles) - 0.02;
const TO = Math.max(...angles) + 0.02;
/** The angle behind which the share `q` of the dome lies. */
function cutAt(q: number): number {
  if (q <= 0) return FROM;
  if (q >= 1) return TO;
  let [a, b] = [FROM, TO];
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (area(cutShape(DOME, [before(m)])) < q * area(DOME)) a = m;
    else b = m;
  }
  return (a + b) / 2;
}
/** About equal: the middle one has two seams to carry, so it gets a little more. */
const CUTS = [0, 0.315, 0.685, 1].map(cutAt);

interface Plate {
  readonly body: Point[];
  readonly rim: Point[][];
  readonly brim: Point[][];
  /** Its front edge, from the brim to the crown (none on the last one). */
  readonly edge: Point[] | null;
}

/** The front edge of what lies behind the angle `a`. */
function edgeAt(a: number): Point[] {
  const n = before(a);
  return cutShape(DOME, [n]).filter((p) => Math.abs(side(p, n)) < 1e-6);
}
const cutPlate = (a: number, b: number): Plate => {
  const planes = [after(a), before(b)];
  return {
    body: cutShape(DOME, planes),
    rim: cutLine(LOOP, planes),
    brim: cutLine(BAND, planes),
    edge: b >= TO ? null : edgeAt(b),
  };
};
const WHOLE: readonly Plate[] = Array.from({ length: PLATES }, (_, i) => cutPlate(CUTS[i] as number, CUTS[i + 1] as number));
/** The seams of the plan: where the plates will meet. */
const SEAMS: readonly Point[][] = CUTS.slice(1, -1).map(edgeAt);

function turned(l: Line, angle: number, k: number): Point[] {
  const [c, s] = [Math.cos(angle) * k, Math.sin(angle) * k];
  return l.map((p) => ({ x: PIVOT.x + (p.x - PIVOT.x) * c - (p.y - PIVOT.y) * s, y: PIVOT.y + (p.x - PIVOT.x) * s + (p.y - PIVOT.y) * c }));
}

export interface PlateLook {
  /** `lap`: one line where a plate lies over the next one; `gap`: a dark gap between two edges. */
  readonly seam: 'lap' | 'gap';
  /** The outline of a plate and its seam, css px. */
  readonly line: number;
  readonly edge: number;
  /** Every other plate is a shade lighter. */
  readonly pairs: boolean;
}

/** The places of the plates still to come: one thin outline holds the helmet together, the seams are dots. */
export function plan(p: Pen, x: number, y: number, w: number, color: number, alpha: number): void {
  p.lines([LOOP, BAND], x, y, w, 1, color, alpha * 0.5);
  const k = w / 100;
  for (const l of SEAMS) {
    const [a, b] = [l[0], l.at(-1)];
    if (a === undefined || b === undefined) continue;
    const n = Math.max(2, Math.round((Math.hypot(b.x - a.x, b.y - a.y) * k) / 3.1));
    for (let i = 1; i < n; i++) p.g.circle(x + (a.x + ((b.x - a.x) * i) / n) * k, y + (a.y + ((b.y - a.y) * i) / n) * k, 0.62);
  }
  p.g.fill({ color, alpha: alpha * 0.8 });
}

/** The plates of a unit `p` made. `small`: the stack stands at the ring, only plates in their place show. */
export function plates(p: Pen, x: number, y: number, w: number, made: number, tone: number, lit: number, alpha: number, look: PlateLook, small: number): void {
  const k = w / 100;
  const at = made * PLATES;
  const there = Math.min(PLATES, Math.floor(at + 1e-6));
  const hatch = HATCHES[fightLook.piece];
  const ground = LIT.ground;
  const line = look.line * (1 - 0.3 * small);
  const flatten = (l: Line): number[] => l.flatMap((q) => [x + q.x * k, y + q.y * k]);
  const draw = (i: number, turn: number, grow: number): void => {
    const plate = WHOLE[i] as Plate;
    const still = turn === 0 && grow === 1;
    const move = (l: Line): Point[] => (still ? [...l] : turned(l, turn, grow));
    // Under way, only what has come out from under the plate before it shows.
    const out = [after(CUTS[i] as number)];
    const moved = (l: Line): Point[][] => (still ? [[...l]] : cutLine(move(l), out));
    const body = still ? plate.body : cutShape(move(plate.body), out);
    const shade = (look.pairs && i === 1 ? 0.14 : 0) + ground + small * 0.1;
    p.g.poly(flatten(body)).fill({ color: mixColor(DARK_PLATE, tone, shade), alpha });
    if (hatch !== undefined && small < 1) {
      const unit = (Math.max(1, w / 21) ** 0.5 * 21) / 20;
      const planes = [after(CUTS[i] as number), before(CUTS[i + 1] as number)];
      for (const [a, b] of hatchAcross(DOME, 0, (hatch.pitch * unit) / k)) for (const l of cutLine([a, b], planes).flatMap(moved)) p.path(l, x, y, w);
      p.g.stroke({ width: p.hair(hatch.width * unit), color: mixColor(DARK_PLATE, tone, LIT.rule + shade - ground), alpha: alpha * (1 - small) });
    }
    p.lines([...plate.rim, ...plate.brim].flatMap(moved), x, y, w, line, lit, alpha);
    if (plate.edge !== null) {
      const edge = move(plate.edge);
      if (look.seam === 'gap') {
        // The gap lies on the side of the next plate; the plate keeps its own edge beside it.
        p.lines([edge], x, y, w, look.edge + 1.6, CASING, alpha);
        p.lines([turned(edge, -(look.edge * 0.5 + 0.3) / k / REACH, 1)], x, y, w, look.edge, lit, alpha);
      } else {
        p.lines([edge], x, y, w, look.edge, lit, alpha);
      }
    }
  };
  // The one that slides lies under those in their place, a little lower than they do until it is home.
  const q = Math.min(1, (at - there) / SLIDE);
  if (there < PLATES && q > 0 && small < 0.5) {
    const wide = (CUTS[there + 1] as number) - (CUTS[there] as number);
    if (there === 0) {
      // Nothing to come from under yet: the first one rises from the back of the brim.
      const cut = cutAt(q * 0.315);
      const plate = cutPlate(FROM, cut);
      p.g.poly(flatten(plate.body)).fill({ color: mixColor(DARK_PLATE, tone, ground), alpha });
      p.lines([...plate.rim, ...plate.brim, ...(plate.edge === null ? [] : [plate.edge])], x, y, w, line, lit, alpha);
    } else draw(there, -wide * (1 - q), q >= 1 ? 1 : 0.965);
  }
  // The strap comes last: only a finished helmet has it.
  if (there === PLATES) p.lines([STRAP], x, y, w, line, lit, alpha);
  for (let i = there - 1; i >= 0; i--) draw(i, 0, 1);
}
