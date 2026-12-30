/**
 * The motion behind the start menu (#474, BG5 "Set" of docs/design/mockups/menu-background.html): a
 * scripted decoration drawn on one 2D canvas. Nothing here is the game: no simulation, no server,
 * no rule. The pieces borrow the Engraved looks of the match map (#839, after #829: the packet, the
 * helmet, the planned order's ribbon of either side with the amber target, the edge of sight), the
 * fights are its line-ups (#1148, `menuLines.ts`), and all of it moves along the roads of the menu map
 * on a fixed script that depends only on the clock:
 *
 * - idle and from found on, BG1 "Living front": supply packets ride from the capital to the own
 *   cities, a recruit leaves the capital every 11 s, a group walks an own road; once a pair is found
 *   the own order and the opponent's intent meet in the middle city; once confirmed the two groups
 *   march there, open into two lines and fight in rounds of 2 s;
 * - searching, the BG2 scout: it walks the front road into the fog and waits at its edge; its sight
 *   is a hole in the fog (`sightOf`), cut by the fog layer, not drawn here;
 * - queue locked: the supply stands, dimmed.
 */
import { ringRadius } from '../render/cityLayout.ts';
import { provinceHelmetShare } from '../render/helmetFit.ts';
import { BEAT } from '../render/lineStory.ts';
import { CAPTURE, CITY_ENGRAVED, CUT, DARK_PLATE, PROVINCE_ENGRAVED } from '../render/style.ts';
import { colourOf } from './canvasPen.ts';
import { putHelmet } from './helmetStamps.ts';
import {
  TICK_HZ,
  captureLook,
  capturesAt,
  fightOf,
  type Capture,
  type CaptureScript,
} from './menuCaptures.ts';
import type { Fight } from './menuFights.ts';
import { MenuLines } from './menuLines.ts';
import {
  PIECES_PX,
  menuCityRadius,
  type BackdropPhase,
  type Point,
  type Scene,
} from './menuScene.ts';
import { MENU_INK } from './menuPieces.ts';
import type { Story } from './menuStory.ts';

/** The point at share `q` of the way from `a` to `b`. */
const between = (a: Point, b: Point, q: number): Point => ({
  x: a.x + (b.x - a.x) * q,
  y: a.y + (b.y - a.y) * q,
});

export interface MotionClock {
  readonly phase: BackdropPhase;
  /** Seconds since the phase began. */
  readonly t: number;
  /** Seconds of a clock that never restarts: the loops do not jump when the phase changes. */
  readonly g: number;
  /** Seconds in the queue when the phase began: where the scout is, how big the stack has grown. */
  readonly waited: number;
  /** `prefers-reduced-motion`: one still frame without pulses. */
  readonly reduced: boolean;
}

/** The colours of the tokens (app.css), read once from the page. */
export interface Palette {
  readonly bg: string;
  readonly paper: string;
  readonly dim: string;
  readonly you: string;
  readonly enemy: string;
  /** The dark casing under every coloured mark (Engraved, #839). */
  readonly casing: string;
  /** The font of numbers (EB Garamond). */
  readonly text: string;
}

export const FALLBACK_PALETTE: Palette = {
  bg: '#16130f',
  // The ink of the pieces' lines, darker and warmer than the text's ivory (#865).
  paper: MENU_INK,
  dim: '#ada38f',
  you: '#86a6ea',
  enemy: '#e5785e',
  casing: '#060504',
  text: "'EB Garamond', Georgia, serif",
};

/** The token colours of the page (`app.css`), read from `element`. */
export function readPalette(element: Element): Palette {
  const style = getComputedStyle(element);
  const token = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    bg: token('--bg', FALLBACK_PALETTE.bg),
    paper: FALLBACK_PALETTE.paper,
    dim: token('--text-dim', FALLBACK_PALETTE.dim),
    you: token('--you', FALLBACK_PALETTE.you),
    enemy: token('--enemy', FALLBACK_PALETTE.enemy),
    casing: token('--casing', FALLBACK_PALETTE.casing),
    text: token('--font-text', FALLBACK_PALETTE.text),
  };
}

/**
 * The moment a still frame shows for each phase (reduced motion): idle mid-loop, the scout on its
 * way, the order fixed, the two groups in the fight, the supply stopped.
 */
export const STILL_AT: Readonly<Record<BackdropPhase, number>> = {
  idle: 20.6,
  search: 14,
  found: 2.2,
  confirmed: 5.4,
  banned: 1,
};

/** The scout walks this fast (px per second at scale 1) and sees this far (px at scale 1). */
const SCOUT_SPEED = 18;
const SIGHT = 64;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const ease = (u: number): number => 1 - (1 - clamp(u, 0, 1)) ** 3;

/** A stable pseudo random number in [0, 1) for the k-th event of a loop (no `Math.random`). */
export function pick(k: number, salt: number): number {
  let x = Math.imul(k + 1, 374761393) ^ Math.imul(salt + 7, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

interface At extends Point {
  readonly angle: number;
}

function lengthOf(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/** The point `d` px along `path`, with the direction of its road. */
export function along(path: readonly Point[], d: number): At {
  let rest = d;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (rest <= l || i === path.length - 1) {
      const u = l > 0 ? clamp(rest / l, 0, 1) : 0;
      return {
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    rest -= l;
  }
  const first = path[0] ?? { x: 0, y: 0 };
  return { x: first.x, y: first.y, angle: 0 };
}

/** The part of `path` from `d0` to `d1` px. */
function slice(path: readonly Point[], d0: number, d1: number): Point[] {
  const out: Point[] = [along(path, d0)];
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    total += Math.hypot(b.x - a.x, b.y - a.y);
    if (total > d0 && total < d1) out.push(b);
  }
  out.push(along(path, d1));
  return out;
}

/** A gentle arc from `a` to `b` (the shape of an order on the match map), as points. */
function arc(a: Point, b: Point, bend: number, steps = 32): Point[] {
  const cx = (a.x + b.x) / 2 + (b.y - a.y) * bend;
  const cy = (a.y + b.y) / 2 - (b.x - a.x) * bend;
  const out: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const v = 1 - u;
    out.push({
      x: v * v * a.x + 2 * v * u * cx + u * u * b.x,
      y: v * v * a.y + 2 * v * u * cy + u * u * b.y,
    });
  }
  return out;
}

function trace(c: CanvasRenderingContext2D, path: readonly Point[]): void {
  c.beginPath();
  path.forEach((p, i) => {
    if (i === 0) c.moveTo(p.x, p.y);
    else c.lineTo(p.x, p.y);
  });
}

/**
 * A ring of the Engraved weight system (Fine rings, ui-style 55p): a hairline of `colour` on a dark
 * casing, `dash` for a dashed one.
 */
function fineRing(
  c: CanvasRenderingContext2D,
  k: Palette,
  p: Point,
  r: number,
  colour: string,
  alpha: number,
  dash: readonly number[] = [],
): void {
  if (alpha <= 0) return;
  c.save();
  c.globalAlpha *= alpha;
  c.setLineDash(dash);
  c.beginPath();
  c.arc(p.x, p.y, Math.max(0.1, r), 0, Math.PI * 2);
  c.strokeStyle = k.casing;
  c.lineWidth = 2.6;
  c.stroke();
  c.strokeStyle = colour;
  c.lineWidth = 1;
  c.stroke();
  c.restore();
}

/** The colours of the two sides as the shapes of the match take them. */
export const sideColours = (k: Palette): readonly [number, number] => [
  colourOf(k.you, 0x86a6ea),
  colourOf(k.enemy, 0xe5785e),
];

/** The pixels of the screen a CSS px has on `c` (a recorder of the tests has no transform). */
export function ratioOf(c: CanvasRenderingContext2D): number {
  const { getTransform } = c as Partial<CanvasRenderingContext2D>;
  return getTransform === undefined ? 1 : getTransform.call(c).a;
}
/** That of the frame being drawn (`drawMotion`). */
let ratio = 1;

/**
 * A group as the match draws one (`helmetStamps.ts`): the own faces right, the enemy's left; the charge
 * stands solid in the dome up to `share`.
 */
function drawHelmet(
  c: CanvasRenderingContext2D,
  k: Palette,
  p: Point,
  side: 0 | 1,
  o: {
    readonly width: number;
    readonly share?: number;
    readonly alpha?: number;
    readonly face?: number;
  },
): void {
  const face = o.face ?? (side === 0 ? 1 : -1);
  const at = { x: p.x, y: p.y, width: o.width, face };
  putHelmet(c, o.share ?? 1, side, sideColours(k), at, o.alpha ?? 1, ratio);
}

/** The width of a helmet on the backdrop, px. */
const UNIT_W = 18;
/** A helmet standing in a node is at most this many radii of the node's plate wide (fully inside). */
const FIT = 1.6;
/** A walker gets down to the size of the node it walks into over this many px. */
const FIT_FROM = 14;

/** A node a unit can stand in: where, the radius of its plate and the scale of its pieces (px). */
interface Stand extends Point {
  readonly r: number;
  readonly ps: number;
  readonly city: boolean;
}

const STANDS = new WeakMap<Scene, readonly Stand[]>();
/** The nodes of the scene being drawn (set at the start of a frame: `drawMotion`). */
let stands: readonly Stand[] = [];

function standsOf(scene: Scene): readonly Stand[] {
  const known = STANDS.get(scene);
  if (known !== undefined) return known;
  // Px a world unit of a piece on the screen, as the map layer draws the nodes.
  const ps = Math.min(scene.scale, PIECES_PX);
  const made = scene.nodes.map((n) => ({
    x: n.x,
    y: n.y,
    ps,
    city: n.city,
    // The disc of a city, the dark plate of a province: what the match draws a unit on.
    r: (n.city ? menuCityRadius(n.kind) : PROVINCE_ENGRAVED.plate) * ps,
  }));
  STANDS.set(scene, made);
  return made;
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/**
 * The look of a node with a unit in it, as the match draws it (`cityBodySpec` and `provinceBodySpec`
 * with `occupied`, #847): the dark plate the helmet stands on instead of the owner's colour (and the
 * capital's star), on the cut and inside the ink rim of a city; a province is only the dark disc.
 */
function occupied(c: CanvasRenderingContext2D, k: Palette, n: Stand, alpha: number): void {
  if (alpha <= 0) return;
  c.save();
  c.globalAlpha *= alpha;
  if (n.city) {
    c.globalAlpha *= CITY_ENGRAVED.cut.alpha;
    c.fillStyle = hex(CUT);
    c.beginPath();
    c.arc(n.x, n.y, n.r + CITY_ENGRAVED.cut.grow * n.ps, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = alpha;
  }
  c.fillStyle = hex(DARK_PLATE);
  c.beginPath();
  c.arc(n.x, n.y, n.r, 0, Math.PI * 2);
  c.fill();
  if (n.city) {
    c.strokeStyle = k.paper;
    c.lineWidth = CITY_ENGRAVED.rim.width * n.ps;
    c.beginPath();
    c.arc(n.x, n.y, n.r + CITY_ENGRAVED.rim.grow * n.ps, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
}

/** The width in a province, worked out once. */
const PROVINCE_W = UNIT_W * provinceHelmetShare();

/**
 * The width of a helmet standing in `n`: a city's plate holds it whole; a province keeps the share
 * of its width the match gives a small group there (A6 "Larger province", #949), the helmet
 * overhanging the small plate as it does on the map.
 */
const fitWidth = (n: Stand): number => (n.city ? Math.min(UNIT_W, n.r * FIT) : PROVINCE_W);

/**
 * How wide a group is at `p`: 18 px. Near a node too small for it (a province) it narrows to fit as it
 * walks in, so it does not jump in size at the door.
 */
function widthAt(p: Point): number {
  let width = UNIT_W;
  for (const n of stands) {
    const fit = fitWidth(n);
    if (fit >= UNIT_W) continue;
    const near = Math.hypot(n.x - p.x, n.y - p.y) / FIT_FROM;
    if (near < 1) width = Math.min(width, fit + (UNIT_W - fit) * near);
  }
  return width;
}

/**
 * A unit walking at `p`, charged (`share` of it). No number over it: the backgrounds count nothing
 * (owner, #866).
 */
function unit(
  c: CanvasRenderingContext2D,
  k: Palette,
  p: Point,
  side: 0 | 1,
  alpha = 1,
  share = 1,
): void {
  drawHelmet(c, k, p, side, { alpha, share, width: widthAt(p) });
}

/**
 * A unit standing in the node at `p` (a walker that arrived, a garrison, a recruit, a group
 * gathering): in the middle of the node, fully inside it, on the occupied plate, as the match
 * draws a group in a city. `p` is not a node: it is a walker.
 */
function stand(
  c: CanvasRenderingContext2D,
  k: Palette,
  p: Point,
  side: 0 | 1,
  alpha = 1,
  share = 1,
): void {
  const node = stands.find((n) => Math.hypot(n.x - p.x, n.y - p.y) < 1);
  if (node === undefined) {
    unit(c, k, p, side, alpha, share);
    return;
  }
  occupied(c, k, node, alpha);
  drawHelmet(c, k, node, side, { alpha, share, width: fitWidth(node) });
}

/**
 * A supply packet, Engraved (#858): a square of the own colour on a dark casing with an ink outline,
 * turned along its road; no tail.
 */
function packet(c: CanvasRenderingContext2D, k: Palette, p: At, alpha: number): void {
  c.save();
  c.globalAlpha = alpha;
  c.translate(p.x, p.y);
  c.rotate(p.angle);
  c.fillStyle = k.casing;
  c.fillRect(-4.6, -4.6, 9.2, 9.2);
  c.fillStyle = k.you;
  c.fillRect(-3, -3, 6, 6);
  c.strokeStyle = k.paper;
  c.lineWidth = 0.8;
  c.strokeRect(-4, -4, 8, 8);
  c.restore();
}

/** Supply: a packet leaves the capital every 1.4 s for one of the own nodes; `frozen` stops it. */
function supply(
  c: CanvasRenderingContext2D,
  k: Palette,
  story: Story,
  scale: number,
  g: number,
  alpha: number,
  frozen: boolean,
): void {
  const routes = story.supply;
  if (routes.length === 0) return;
  const every = 1.4;
  const speed = 55 * scale;
  for (let n = Math.floor((g - 14) / every); n <= Math.floor(g / every); n += 1) {
    if (n < 0) continue;
    const route = routes[Math.floor(pick(n, 1) * routes.length)] as readonly Point[];
    const length = lengthOf(route);
    const s = g - n * every;
    const d = s * speed;
    if (d <= length - 10) packet(c, k, along(route, d), alpha);
    else if (!frozen && s - length / speed < 0.6) {
      const u = (s - length / speed) / 0.6;
      fineRing(c, k, route[route.length - 1] as Point, 11 + 3 * u, k.you, (1 - u) * alpha);
    }
  }
}

/** Drills and recruits: a group walks an own road every 6.5 s; a recruit leaves the capital every 11 s. */
function drills(
  c: CanvasRenderingContext2D,
  k: Palette,
  story: Story,
  scale: number,
  g: number,
): void {
  const roads = story.ownRoads;
  const speed = 22 * scale;
  if (roads.length > 0) {
    const every = 6.5;
    for (let n = Math.floor((g - 14) / every); n <= Math.floor(g / every); n += 1) {
      if (n < 0) continue;
      const road = roads[Math.floor(pick(n, 2) * roads.length)] as readonly [Point, Point];
      const [from, to] = pick(n, 3) < 0.5 ? road : ([road[1], road[0]] as const);
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const s = g - n * every;
      const d = s * speed;
      if (d <= length) unit(c, k, along([from, to], d), 0, clamp(s / 0.4, 0, 1));
      else if (s - length / speed < 0.8) {
        stand(c, k, to, 0, 1 - (s - length / speed) / 0.8);
      }
    }
  }
  const routes = story.supply;
  if (routes.length === 0) return;
  const every = 11;
  const n = Math.floor(g / every);
  const s = g - n * every;
  const route = routes[Math.floor(pick(n, 5) * routes.length)] as readonly Point[];
  const capital = route[0] as Point;
  const length = lengthOf(route);
  if (s < 1.2) {
    fineRing(c, k, capital, 18 + 8 * ease(s / 1.2), k.you, 1 - s / 1.2);
    stand(c, k, capital, 0, clamp(s / 0.3, 0, 1));
  } else {
    const d = (s - 1.2) * speed;
    const end = route[route.length - 1] as Point;
    if (d <= length) unit(c, k, along(route, d), 0);
    else if (d <= length + 18) stand(c, k, end, 0, 1 - (d - length) / 18);
  }
}

/** The outline of a ribbon along `path` (`body` wide at its head, `head` long), as points. */
function ribbonOutline(
  path: readonly Point[],
  body: number,
  head: number,
  halfHead: number,
): Point[] {
  const length = lengthOf(path);
  const left: Point[] = [];
  const right: Point[] = [];
  const steps = 36;
  for (let i = 0; i <= steps; i += 1) {
    const d = ((length - head) * i) / steps;
    const p = along(path, d);
    // The tail narrows to 0.82 of the body (RIBBON.tailRatio of the match).
    const w = (body * (0.82 + 0.18 * clamp(d / (length * 0.35), 0, 1))) / 2;
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    left.push({ x: p.x + nx * w, y: p.y + ny * w });
    right.push({ x: p.x - nx * w, y: p.y - ny * w });
  }
  const base = along(path, length - head);
  const tip = along(path, length);
  const nx = -Math.sin(base.angle);
  const ny = Math.cos(base.angle);
  return [
    ...left,
    { x: base.x + nx * halfHead, y: base.y + ny * halfHead },
    tip,
    { x: base.x - nx * halfHead, y: base.y - ny * halfHead },
    ...right.reverse(),
  ];
}

/**
 * A planned order, the Engraved ribbon of the match (`RIBBON_ENGRAVED`, smaller for the menu): a
 * dark casing round a dark plate hatched in the side's colour (the own horizontal, the enemy's at
 * 45 degrees, as their Border bands) inside a hairline of the colour; the own one runs a dash
 * while it is not fixed yet.
 */
function order(
  c: CanvasRenderingContext2D,
  k: Palette,
  from: Point,
  to: Point,
  o: {
    readonly side: 0 | 1;
    readonly flash: number;
    readonly fixed: boolean;
    readonly run: number | null;
    readonly alpha: number;
  },
): void {
  const full = arc(from, to, o.side === 0 ? 0.28 : -0.28);
  const total = lengthOf(full);
  const path = slice(full, 14, total - 12);
  const outline = ribbonOutline(path, 9.5, 15, 11);
  const colour = o.side === 0 ? k.you : k.enemy;
  const shape = (): void => {
    trace(c, outline);
    c.closePath();
  };
  c.save();
  c.globalAlpha = o.alpha;
  c.lineJoin = 'round';
  shape();
  c.strokeStyle = k.casing;
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = k.casing;
  c.globalAlpha = o.alpha * 0.9;
  c.fill();
  // The hatch: lines across a box round the ribbon, clipped to it.
  c.save();
  shape();
  c.clip();
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of outline) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  c.globalAlpha = o.alpha * 0.85;
  c.strokeStyle = colour;
  c.lineWidth = o.side === 0 ? 0.9 : 1.1;
  c.beginPath();
  if (o.side === 0) {
    for (let y = y0; y <= y1; y += 2.6) {
      c.moveTo(x0, y);
      c.lineTo(x1, y);
    }
  } else {
    const span = x1 - x0 + (y1 - y0);
    for (let d = 0; d <= span; d += 2.4 * Math.SQRT2) {
      c.moveTo(x0 + d, y0);
      c.lineTo(x0 + d - (y1 - y0), y1);
    }
  }
  c.stroke();
  if (o.flash > 0) {
    c.globalAlpha = o.alpha * 0.45 * o.flash;
    c.fillStyle = k.paper;
    c.fill();
  }
  c.restore();
  c.globalAlpha = o.alpha;
  shape();
  c.strokeStyle = colour;
  c.lineWidth = o.fixed ? 1.4 : 1;
  if (o.run !== null) {
    c.setLineDash([8, 5]);
    c.lineDashOffset = -o.run;
  }
  c.stroke();
  c.restore();
}

/**
 * The target of the opponent's order over a node: an amber arc with marching chevrons, the match's
 * 'att' mark over an own city (the meeting city is where the own order goes too).
 */
function target(
  c: CanvasRenderingContext2D,
  k: Palette,
  at: Point,
  o: { readonly alpha: number; readonly run: number },
): void {
  const r = 17;
  c.save();
  c.globalAlpha = o.alpha;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(at.x, at.y, r, Math.PI * 0.95, Math.PI * 2.05);
  c.strokeStyle = k.casing;
  c.lineWidth = 4.2;
  c.stroke();
  c.strokeStyle = WARN;
  c.lineWidth = 1.6;
  c.stroke();
  // Chevrons on the arc, pointing in, marching along it.
  const count = 4;
  for (let i = 0; i < count; i += 1) {
    const u = (((i + o.run) % count) + count) % count;
    const a = Math.PI * (1.05 + (0.9 * u) / count);
    const x = at.x + Math.cos(a) * (r + 5);
    const y = at.y + Math.sin(a) * (r + 5);
    c.save();
    c.translate(x, y);
    c.rotate(a + Math.PI);
    c.beginPath();
    c.moveTo(-2.4, -3);
    c.lineTo(1.6, 0);
    c.lineTo(-2.4, 3);
    c.strokeStyle = k.casing;
    c.lineWidth = 3;
    c.stroke();
    c.strokeStyle = WARN;
    c.lineWidth = 1.2;
    c.stroke();
    c.restore();
  }
  c.restore();
}

/** The amber of warnings (`--warn`): never the opponent. */
const WARN = '#e6ab42';

/** How much of the enemy's pieces shows at a point: they fade into the fog like all that is theirs. */
const seenIn =
  (scene: Scene) =>
  (side: 0 | 1, p: Point): number =>
    side === 1 && scene.fog
      ? 1 - clamp((p.x - scene.fadeStart) / Math.max(1, scene.fogStart - scene.fadeStart), 0, 1)
      : 1;

/** The helmets of a line-up against those of the match at its normal zoom. */
const LINE_SHARE = 0.7;
/** In a small window the cities are smaller, and the line-ups with them, down to this. */
const LINE_LEAST = 0.55;

const LINES = new WeakMap<Scene, MenuLines>();

/** The line-ups of `scene`; `cells`: the areas of its map, for the ground they stand on. */
export function linesOf(
  scene: Scene,
  cells: readonly (readonly Point[])[] | null = null,
): MenuLines {
  let lines = LINES.get(scene);
  if (lines === undefined) {
    const share = Math.max(LINE_LEAST, LINE_SHARE * Math.min(1, scene.scale / PIECES_PX));
    lines = new MenuLines(scene, share, cells);
    LINES.set(scene, lines);
  }
  return lines;
}

/** The fight of a capture of the loop on `lines`. */
export const captureFight = (lines: MenuLines, capture: Capture): Fight =>
  lines.fightOf(capture, () => fightOf(capture, lines.road(capture.from, capture.node)));

/** The fight of a confirmed pair in the middle city: three rounds cancel out, then the own side hits. */
function pairFight(lines: MenuLines, story: Story): Fight {
  const inner = lines.road(story.frontCity.id, story.meeting.id);
  return {
    node: story.meeting.id,
    road: lines.road(story.entry.id, story.meeting.id),
    ...(inner >= 0 ? { inner } : {}),
    outer: 1,
    forces: [
      [5, 5],
      [5, 3],
    ],
    rounds: ['both', 'both', 'both', 0, 0],
    end: null,
  };
}

/** The lines of the still picture of less motion stand: opened, before the first shot. */
const STILL_TICKS = 13;

/**
 * The captures of the loop (#866, `menuCaptures.ts`) as the match draws one (#1148): the group walks from
 * its city to the one it takes, the garrison shows in the middle; both open into their lines and fight
 * (`menuLines.ts`); the survivors gather, walk in, and the ring of their colour leaves the city (the flood
 * of the area is the map layer's, `menuPaint.ts`); the fallen lie a while. The opponent's pieces fade
 * into the fog like everything of theirs; its capture is half as strong (`calm`, as the match draws an
 * enemy capture).
 */
function drawCaptures(
  c: CanvasRenderingContext2D,
  k: Palette,
  scene: Scene,
  lines: MenuLines,
  script: CaptureScript,
  g: number,
): void {
  // Px a world unit of a piece on the screen.
  const ps = Math.min(scene.scale, PIECES_PX);
  const seen = seenIn(scene);
  const look = { colours: sideColours(k), ratio, seen };
  for (const { capture, u } of capturesAt(script, g)) {
    const node = scene.nodes.find((n) => n.id === capture.node);
    const from = scene.nodes.find((n) => n.id === capture.from);
    if (node === undefined || from === undefined) continue;
    const shown = captureLook(capture, u);
    const attacker = capture.by;
    const defender: 0 | 1 = attacker === 0 ? 1 : 0;
    const fight = captureFight(lines, capture);
    const ring = ringRadius(menuCityRadius(node.kind)) * ps;
    if (shown.guard !== null) {
      const share = capture.guard[1] / capture.guard[0];
      stand(c, k, node, defender, shown.guard * seen(defender, node), share);
    }
    if (shown.approach !== null) {
      const fromRing = ringRadius(menuCityRadius(from.kind)) * ps;
      const length = Math.hypot(from.x - node.x, from.y - node.y) || 1;
      const start = between(from, node, Math.min(0.5, (fromRing + 9) / length));
      const p = between(start, lines.mouth(fight, attacker), shown.approach.share);
      unit(c, k, p, attacker, shown.approach.alpha * seen(attacker, p));
    }
    if (shown.fight !== null) {
      lines.fallen(c, fight, shown.fight, look);
      // The garrison has left the city: its dark plate goes as they walk out.
      const node0 = stands.find((n) => Math.hypot(n.x - node.x, n.y - node.y) < 1);
      const opens = 1 - shown.fight / BEAT.open;
      if (node0 !== undefined && opens > 0) occupied(c, k, node0, opens * seen(defender, node));
      for (const crown of lines.draw(c, fight, shown.fight, look)) {
        const inside = clamp(
          1.5 - (1.5 * Math.hypot(crown.x - node.x, crown.y - node.y)) / ring,
          0,
          1,
        );
        const alpha = crown.alpha * seen(crown.side, crown);
        if (node0 !== undefined) occupied(c, k, node0, inside * alpha);
        const width = widthAt(crown) * crown.swell;
        drawHelmet(c, k, crown, crown.side, {
          width,
          share: crown.charge,
          alpha,
          face: crown.face,
        });
      }
    }
    if (shown.winner !== null) {
      const [units, charged] = capture.force;
      const left = (charged - capture.rounds.length - 1) / units;
      stand(c, k, node, attacker, shown.winner * seen(attacker, node), left);
    }
    const colour = attacker === 0 ? k.you : k.enemy;
    if (shown.ring !== null && shown.ring.ring > 0) {
      const r = ring + shown.ring.ringRadius * ps;
      c.save();
      c.globalAlpha = shown.ring.ring * seen(attacker, node);
      c.beginPath();
      c.arc(node.x, node.y, r, 0, Math.PI * 2);
      c.strokeStyle = k.casing;
      c.lineWidth = CAPTURE.ring.casing;
      c.stroke();
      c.strokeStyle = colour;
      c.lineWidth = CAPTURE.ring.line;
      c.stroke();
      c.restore();
    }
  }
}

/**
 * The edge of the scout's sight, as the match draws the edge of sight (the Ruled veil): a double
 * hairline on a dark casing with short ticks out into the fog.
 */
function sightEdge(
  c: CanvasRenderingContext2D,
  k: Palette,
  s: Point & { r: number },
  alpha: number,
): void {
  c.save();
  c.globalAlpha = alpha;
  c.beginPath();
  c.arc(s.x, s.y, s.r, 0, Math.PI * 2);
  c.strokeStyle = k.casing;
  c.lineWidth = 3.2;
  c.stroke();
  c.strokeStyle = k.paper;
  c.lineWidth = 0.7;
  for (const off of [-1, 1]) {
    c.beginPath();
    c.arc(s.x, s.y, s.r + off, 0, Math.PI * 2);
    c.stroke();
  }
  const ticks = Math.max(12, Math.round((2 * Math.PI * s.r) / 7));
  c.beginPath();
  for (let i = 0; i < ticks; i += 1) {
    const a = (i * 2 * Math.PI) / ticks;
    c.moveTo(s.x + Math.cos(a) * (s.r + 1.4), s.y + Math.sin(a) * (s.r + 1.4));
    c.lineTo(s.x + Math.cos(a) * (s.r + 4.4), s.y + Math.sin(a) * (s.r + 4.4));
  }
  c.stroke();
  c.restore();
}

/** Where the scout is and how far it sees; `null` outside the queue. */
export interface Sight extends Point {
  readonly r: number;
  /** The scout is at the end of its road and waits. */
  readonly waiting: boolean;
  /** How far the scout has walked along `Story.scoutPath` (px): its trail. */
  readonly walked: number;
}

/** The scout of the search, and its sight widening to the enemy capital once a pair is found. */
export function sightOf(scene: Scene, story: Story, clock: MotionClock): Sight | null {
  if (clock.phase === 'idle' || clock.phase === 'banned') return null;
  const path = story.scoutPath;
  const length = lengthOf(path);
  const searching = clock.phase === 'search';
  const elapsed = clock.waited + (searching ? clock.t : 0);
  const d = searching ? Math.min(length, elapsed * SCOUT_SPEED * scene.scale) : length;
  const p = along(path, d);
  const base = Math.max(40, SIGHT * scene.scale);
  if (searching) return { x: p.x, y: p.y, r: base, waiting: d >= length, walked: d };
  const need = Math.hypot(scene.enemyCapital.x - p.x, scene.enemyCapital.y - p.y) + 40;
  const u = clock.reduced || clock.phase === 'confirmed' ? 1 : ease(clock.t / 1.2);
  return { x: p.x, y: p.y, r: base + (need - base) * u, waiting: false, walked: d };
}

/**
 * The motion under fog (#945): the entry screen's fights and captures are a quiet background, so what
 * is drawn so far is veiled in the dark of the match's fog (only the drawn pixels: `source-atop`).
 */
const ENTRY_FOG = 0.42;

export function veilInFog(c: CanvasRenderingContext2D, k: Palette, scene: Scene): void {
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.globalAlpha = ENTRY_FOG;
  c.fillStyle = k.bg;
  c.fillRect(0, 0, scene.width, scene.height);
  c.restore();
}

/** Draws one frame of the motion into `c` (CSS px, the caller sets the device pixel transform). */
export function drawMotion(
  c: CanvasRenderingContext2D,
  k: Palette,
  scene: Scene,
  story: Story,
  clock: MotionClock,
  script: CaptureScript | null = null,
  lines: MenuLines = linesOf(scene),
): void {
  const { phase, t, g, reduced } = clock;
  const scale = scene.scale;
  stands = standsOf(scene);
  ratio = ratioOf(c);
  // The group gathering at the front city (no count over it: #866).
  const stack = (): void => {
    stand(c, k, story.frontCity, 0);
  };

  if (phase === 'banned') {
    supply(c, k, story, scale, 4.2, 0.45, true);
    stack();
    return;
  }
  // The captures of the loop go on behind every other phase (#866).
  if (script !== null && !reduced) drawCaptures(c, k, scene, lines, script, g);
  if (phase === 'idle') {
    supply(c, k, story, scale, g, 1, false);
    drills(c, k, story, scale, g);
    stack();
    return;
  }

  supply(c, k, story, scale, g, 0.7, false);
  const sight = sightOf(scene, story, clock);
  if (sight !== null && phase !== 'confirmed') {
    const trail = slice(story.scoutPath, 0, Math.max(0.1, sight.walked));
    c.save();
    c.globalAlpha = 0.35;
    c.strokeStyle = k.paper;
    c.lineWidth = 2.4;
    c.lineCap = 'round';
    trace(c, trail);
    c.stroke();
    c.restore();
    const breathe = sight.waiting && !reduced ? 0.5 - 0.5 * Math.cos((g * Math.PI * 2) / 2.4) : 0.5;
    const fade = phase === 'found' ? 1 - (reduced ? 1 : ease(t / 1.2)) : 1;
    if (fade > 0) sightEdge(c, k, sight, (0.45 + 0.35 * breathe) * fade);
    unit(c, k, { x: sight.x, y: sight.y - 2 }, 0);
  }

  if (phase === 'search') {
    stack();
    return;
  }

  if (phase === 'found') {
    stack();
    const pulse = reduced ? 1 : clamp(t / 0.8, 0, 1);
    const shown = reduced ? 1 : ease(t / 0.6);
    order(c, k, story.entry, story.meeting, {
      side: 1,
      flash: 0,
      fixed: true,
      run: null,
      alpha: shown,
    });
    order(c, k, story.frontCity, story.meeting, {
      side: 0,
      flash: reduced ? 0 : Math.sin(Math.PI * pulse) ** 2,
      fixed: pulse >= 1,
      run: reduced ? null : (g * 20) % 13,
      alpha: 1,
    });
    target(c, k, story.meeting, { alpha: shown, run: reduced ? 0 : (g * 1.6) % 4 });
    return;
  }

  // Confirmed: both groups march to the meeting point (3 s), then the rounds.
  const fight = lines.fightOf(story, () => pairFight(lines, story));
  const march = reduced ? 1 : clamp(t / 3, 0, 1);
  if (march < 1) {
    for (const [side, from] of [
      [1, story.entry],
      [0, story.frontCity],
    ] as const) {
      order(c, k, from, story.meeting, {
        side,
        flash: 0,
        fixed: true,
        run: null,
        alpha: 1 - march,
      });
    }
    // Each walks along its order and ends at the place it opens from.
    const walk = (side: 0 | 1, path: readonly Point[], most: number): Point => {
      const p = along(path, lengthOf(path) * ease(march) * most);
      return between(p, lines.mouth(fight, side), clamp(march, 0, 1) ** 4);
    };
    unit(c, k, walk(0, arc(story.frontCity, story.meeting, 0.28), 0.92), 0);
    unit(c, k, walk(1, [story.entry, story.meeting], 0.85), 1);
    return;
  }
  const look = { colours: sideColours(k), ratio, seen: () => 1 };
  const ticks = reduced ? STILL_TICKS : (t - 3) * TICK_HZ;
  lines.draw(c, fight, ticks, look, reduced);
}
