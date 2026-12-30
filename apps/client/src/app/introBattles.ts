/**
 * The five fights of the opening scene (#839, intro B "Grain" of out-of-game-style-r3.html, its
 * first 2.75 s): on the dark stage, at staggered, irregular moments, a soft pool of light opens
 * over a road at the edges of the menu map; two lines of helmets stand in it (#1148) and three rounds of
 * shots fly, then the light fades from its edge to its centre over the fallen. The pools are holes in the dark stage over the menu
 * map behind it (the map is lit dimly, as through fog, while they are up: `FOG_LIGHT`); the groups
 * and the shots are the line-ups of the match (`menuLines.ts`). A pure function of the time,
 * like the scene.
 *
 * Timings, places and sizes are the mockup's `TL.battles` (hand-set, deterministic); its artboard
 * is 1280 px wide with the menu map laid over it as `layoutEntry` lays it, so a size scales with
 * the scale of the map against the mockup's 1.6.
 */
import { GROUP_HELMET_WIDTH, putHelmet } from './helmetStamps.ts';
import type { Fight } from './menuFights.ts';
import { MenuLines, type LinesLook } from './menuLines.ts';
import { ratioOf, sideColours, type Palette } from './menuMotion.ts';
import type { Point, Scene } from './menuScene.ts';

export interface Battle {
  /** The road it is on: two node ids of the menu map; the fight stands at its middle. */
  readonly between: readonly [number, number];
  /** Onset, then the lengths of the rise, the hold and the fade of the light (seconds). */
  readonly at: number;
  readonly rise: number;
  readonly hold: number;
  readonly fade: number;
  /** The radius of the light (mockup px) and its width against its height. */
  readonly radius: number;
  readonly sx: number;
  /** Who wins the three shots, and a nudge of the place down (mockup px). */
  readonly win: 'own' | 'enemy';
  readonly dy: number;
  /** When the three shots leave, after the onset. */
  readonly shots: readonly [number, number, number];
}

export const BATTLES: readonly Battle[] = [
  {
    between: [6, 0],
    at: 0.38,
    rise: 0.64,
    hold: 0.92,
    fade: 1.66,
    radius: 152,
    sx: 1.1,
    win: 'own',
    dy: -10,
    shots: [0.36, 0.7, 1.12],
  },
  {
    between: [18, 24],
    at: 0.97,
    rise: 0.82,
    hold: 0.5,
    fade: 2.08,
    radius: 188,
    sx: 0.92,
    win: 'enemy',
    dy: 8,
    shots: [0.44, 0.86, 1.04],
  },
  {
    between: [2, 7],
    at: 1.56,
    rise: 0.52,
    hold: 1.16,
    fade: 1.44,
    radius: 134,
    sx: 1.16,
    win: 'enemy',
    dy: 0,
    shots: [0.29, 0.8, 1.33],
  },
  {
    between: [17, 22],
    at: 2.19,
    rise: 0.7,
    hold: 0.71,
    fade: 1.9,
    radius: 168,
    sx: 0.98,
    win: 'own',
    dy: 0,
    shots: [0.38, 0.6, 0.98],
  },
  {
    between: [10, 5],
    at: 2.63,
    rise: 0.57,
    hold: 0.38,
    fade: 1.62,
    radius: 116,
    sx: 1.22,
    win: 'enemy',
    dy: -6,
    shots: [0.31, 0.55, 0.83],
  },
];

/**
 * The fights are a quiet background, not the show (owner, #945): they are seen as through the fog
 * of the match. The pool lets this share of the map's light through, and the groups and their shots
 * are drawn at this share of their strength.
 */
const FOG_LIGHT = 0.5;
const FOG_PIECES = 0.5;
/** The scale of the menu map on the mockup's artboard: its sizes are in px at this scale. */
const MOCKUP_SCALE = 1.6;

const clamp = (v: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, v));
/** Smootherstep: zero slope at both ends, so a light neither pops in nor snaps off. */
const soft = (p: number): number => {
  const x = clamp(p);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/** The last moment a light is up. */
export const BATTLES_END = Math.max(...BATTLES.map((b) => b.at + b.rise + b.hold + b.fade));

/** The light of `b` at `t`: its radius (mockup px) and strength 0..1, or null when it is out. */
export function battleLight(b: Battle, t: number): { r: number; a: number } | null {
  const u = t - b.at;
  if (u <= 0) return null;
  if (u < b.rise) {
    const s = soft(u / b.rise);
    return { r: b.radius * (0.62 + 0.38 * s), a: s };
  }
  if (u < b.rise + b.hold) return { r: b.radius, a: 1 };
  const p = soft((u - b.rise - b.hold) / b.fade);
  if (p >= 1) return null;
  return { r: b.radius * (1 - 0.42 * p), a: 1 - p };
}

/** Where the fight of `b` stands on the screen, or null when the map has no such road. */
export function battlePlace(scene: Scene, b: Battle): Point | null {
  const a = scene.nodes.find((n) => n.id === b.between[0]);
  const c = scene.nodes.find((n) => n.id === b.between[1]);
  if (a === undefined || c === undefined) return null;
  const k = scene.scale / MOCKUP_SCALE;
  return { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 + b.dy * k };
}

/** Whether any light is up at `t`. */
export function anyLight(t: number): boolean {
  return BATTLES.some((b) => battleLight(b, t) !== null);
}

/** The clock of the match runs this many ticks a second here: its shots fly as fast as the mockup's. */
const TICKS = 25;
/** The first shot leaves this many ticks after the contact: the lines stand by then. */
const FIRST = 20;

const LINES = new WeakMap<Scene, MenuLines>();

function linesOf(scene: Scene): MenuLines {
  let lines = LINES.get(scene);
  if (lines === undefined) {
    // On the road, in its light: nothing else is seen, so nothing has to be kept clear of.
    lines = new MenuLines(scene, scene.scale / MOCKUP_SCALE, null);
    LINES.set(scene, lines);
  }
  return lines;
}

/** `b` as a fight of the match: the winner's three against two with one charge, the own side at the left. */
function fightOf(scene: Scene, b: Battle, lines: MenuLines): Fight {
  const winner = b.win === 'own' ? 0 : 1;
  const [three, two] = [
    [3, 3],
    [2, 1],
  ] as const;
  const road = lines.road(...b.between);
  const edge = scene.edges[road];
  return {
    node: null,
    road,
    // Who came from the end `b` of the road stands on that side of its middle.
    outer: edge !== undefined && edge.b.x < edge.a.x ? 0 : 1,
    forces: winner === 0 ? [three, two] : [two, three],
    rounds: ['both', winner, winner],
    times: b.shots.map((s) => FIRST + Math.round((s - b.shots[0]) * TICKS)),
    end: 'road',
  };
}

/** The two lines of `b` and their shots at `t`, `a` the strength of its light; then who fell. */
function fight(
  c: CanvasRenderingContext2D,
  scene: Scene,
  b: Battle,
  t: number,
  a: number,
  look: LinesLook,
): void {
  const lines = linesOf(scene);
  const of = lines.fightOf(b, () => fightOf(scene, b, lines));
  const ticks = FIRST + (t - b.at - b.shots[0]) * TICKS;
  const size = scene.scale / MOCKUP_SCALE;
  c.save();
  c.globalAlpha *= a;
  c.translate(0, b.dy * size);
  lines.fallen(c, of, ticks, look);
  for (const { side, charge, face, swell, alpha, x, y } of lines.draw(c, of, ticks, look)) {
    const at = { x, y, face, width: GROUP_HELMET_WIDTH * size * swell };
    putHelmet(c, charge, side, look.colours, at, alpha, look.ratio);
  }
  c.restore();
}

/**
 * Draws the dark stage at `t` into `c` (CSS px, the caller sets the device pixel transform): the
 * dark everywhere but the pools of the lights, then the fights in them. Returns whether a light
 * was up.
 */
export function drawStage(
  c: CanvasRenderingContext2D,
  k: Palette,
  scene: Scene,
  t: number,
  dark: string,
): boolean {
  c.save();
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.clearRect(0, 0, scene.width, scene.height);
  c.fillStyle = dark;
  c.fillRect(0, 0, scene.width, scene.height);
  const size = scene.scale / MOCKUP_SCALE;
  const lit: { b: Battle; a: number }[] = [];
  // A soft elliptical pool per light: a long, even falloff, no hard rim (the mockup's stops).
  c.globalCompositeOperation = 'destination-out';
  for (const b of BATTLES) {
    const light = battleLight(b, t);
    const place = battlePlace(scene, b);
    if (light === null || place === null) continue;
    lit.push({ b, a: light.a });
    const r = light.r * size;
    c.save();
    c.translate(place.x, place.y);
    c.scale(b.sx, 1);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [at, share] of [
      [0, 1],
      [0.3, 0.95],
      [0.55, 0.74],
      [0.78, 0.34],
      [0.92, 0.09],
      [1, 0],
    ] as const) {
      g.addColorStop(at, `rgba(0, 0, 0, ${String(light.a * share * FOG_LIGHT)})`);
    }
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();
  }
  c.globalCompositeOperation = 'source-over';
  const look = { colours: sideColours(k), ratio: ratioOf(c), seen: () => 1 };
  for (const { b, a } of lit) fight(c, scene, b, t, a * FOG_PIECES, look);
  c.restore();
  return lit.length > 0;
}
