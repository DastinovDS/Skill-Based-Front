/**
 * What a frame of a line-up shows and how its shots are inked (#1077, ui-style 84 and 85), for the match
 * (`lineView.ts`) and for the fights in the picture behind the menu (`app/menuLines.ts`). A frame is a
 * function of the clock of the story. No PixiJS: the lines go to a `Pen`.
 */
import { easeSettle, easeTravel } from '../theme/tokens.ts';
import type { PlayerId } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import { foeOf } from './lineFacts.ts';
import type { LinePlaces, Pose } from './linePlace.ts';
import {
  archPoint,
  easeInOut,
  easeOut,
  easeOutQuad,
  etchPoints,
  headDirection,
} from './lineShot.ts';
import { BEAT, at, type Fx, type Helm, type Story, type Unit } from './lineStory.ts';
import type { Hair, Pen } from './pen.ts';
import { CASING, INK } from './style.ts';

const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

/** The part of a tick in which a helmet goes out once its charge has left. */
const OUT_TICKS = 1;
/** How long the marks of a shot live after it has landed, ticks. */
const SPARK = 6;

// --- The helmets --------------------------------------------------------------------------------------

/** The helmet of a unit: where, how much of its charge shows, how much of it is there, how far it sank. */
export interface UnitLook {
  readonly pose: Pose;
  readonly on: number;
  readonly alpha: number;
  readonly sunk: number;
  /** It stands in the line-up: neither hit nor on its way under the helmet of its group. */
  readonly stands: boolean;
}

/** A unit of `s` at `t`; `null`: it is not there yet, or not any more. */
export function unitLook(places: LinePlaces, s: Story, u: Unit, t: number): UnitLook | null {
  if (t < u.born) return null;
  const falls = u.fell === null ? -1 : (t - u.fell) / BEAT.fall;
  if (falls >= 1 || (u.helm !== null && t >= u.helm.t1)) return null;
  const pose = places.poseOf(s, u, t);
  // The charge is gone in a tenth of a second: the helmet goes out while the shot is still at it.
  const change = at(u.charge, t);
  const on =
    change === undefined || change.on
      ? Number(change?.on ?? true)
      : change.by === 'view' && change.t === u.born
        ? 0
        : 1 - clamp((t - change.t) / OUT_TICKS);
  if (falls >= 0) {
    // Hit: it breaks up and is gone, nothing of it stays that could be taken for a spent one. Once the
    // fight is decided it lies where it was hit (`fallenLayout.ts`).
    const q = easeOutQuad(falls);
    const broken = { ...pose, s: pose.s * (1 - 0.35 * q) };
    return { pose: broken, on, alpha: (1 - q) ** 1.5, sunk: 3 * q, stands: false };
  }
  if (u.helm !== null && t >= u.helm.t0) {
    // The fight is decided: the unit runs under the helmet of its group and is one with it.
    const h = u.helm;
    const q = clamp((t - h.t0) / (h.t1 - h.t0));
    const to = places.helmPose(s, h, h.t0);
    const e = easeTravel(q);
    const run = { ...pose, x: mix(pose.x, to.x, e), y: mix(pose.y, to.y, e) };
    return { pose: run, on, alpha: 1 - clamp((q - 0.72) / 0.28), sunk: 0, stands: false };
  }
  return { pose, on, alpha: 1, sunk: 0, stands: true };
}

/** The helmet the survivors gather under: where, its size against its own, how much of it shows. */
export interface HelmLook {
  readonly pose: Pose;
  readonly swell: number;
  readonly alpha: number;
}

export function helmLook(places: LinePlaces, s: Story, h: Helm, t: number): HelmLook | null {
  if (t < h.t0 || t >= h.gone) return null;
  const ticks = Math.min(2.4, h.t1 - h.t0);
  const rise = places.far ? 1 : clamp((t - (h.t1 - ticks)) / ticks);
  if (rise <= 0) return null;
  const leaves = h.lost ? 1 - clamp((t - (h.gone - BEAT.fade)) / BEAT.fade) : 1;
  return {
    pose: places.helmPose(s, h, t),
    swell: 0.6 + 0.4 * easeSettle(rise),
    alpha: Math.min(1, rise * 1.6) * leaves,
  };
}

// --- The shots ----------------------------------------------------------------------------------------

/** What is seen of a meeting or a hit at a moment, px round the place of its story. */
export type Flash =
  | {
      readonly kind: 'shot';
      readonly side: PlayerId;
      readonly from: Point;
      readonly to: Point;
      /** How far along its arch the head is, 0 to 1. */
      readonly q: number;
      readonly bonus: boolean;
    }
  | {
      readonly kind: 'glance';
      readonly side: PlayerId;
      readonly at: Point;
      readonly q: number;
      readonly angle: number;
    }
  | { readonly kind: 'burst'; readonly side: PlayerId; readonly at: Point; readonly q: number };

/** A shot leaves and lands at the front of the helmet; a bonus shot leaves from its chevron. */
const lift = (p: Pose, bonus: boolean): Point =>
  bonus ? { x: p.x, y: p.y - 13 * p.s } : { x: p.x + p.face * 8 * p.s, y: p.y - 2 * p.s };

export function flashesOf(
  places: LinePlaces,
  s: Story,
  fx: Extract<Fx, { readonly kind: 'meet' | 'hit' }>,
  t: number,
): Flash[] {
  const age = t - fx.t0;
  if (age < 0) return [];
  const { k } = places.field(s);
  if (fx.kind === 'meet') {
    if (age >= BEAT.meet + SPARK) return [];
    const [a, b] = fx.from;
    const pa = lift(places.poseOf(s, a, fx.t0), fx.bonus[0]);
    const pb = lift(places.poseOf(s, b, fx.t0), fx.bonus[1]);
    if (age < BEAT.meet) {
      const q = easeOutQuad(age / BEAT.meet) * 0.5;
      return [
        { kind: 'shot', side: a.side, from: pa, to: pb, q, bonus: fx.bonus[0] },
        { kind: 'shot', side: b.side, from: pb, to: pa, q, bonus: fx.bonus[1] },
      ];
    }
    const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    const top = archPoint(pa, pb, 0.5, k * 0.8);
    return [{ kind: 'glance', side: a.side, at: top, q: (age - BEAT.meet) / SPARK, angle }];
  }
  const flight = (fx.to.fell ?? fx.t0 + BEAT.hit) - fx.t0;
  if (age >= flight + SPARK) return [];
  const p = places.poseOf(s, fx.to, fx.t0 + Math.min(age, flight));
  const to = { x: p.x, y: p.y - 2 * k };
  const { side } = fx.from;
  if (age >= flight) return [{ kind: 'burst', side, at: to, q: (age - flight) / SPARK }];
  const from = lift(places.poseOf(s, fx.from, fx.t0), fx.bonus);
  return [{ kind: 'shot', side, from, to, q: easeInOut(age / flight), bonus: fx.bonus }];
}

/** The colour of each player's lines, by player id. */
export type Inks = readonly [number, number];

const round = (p: Point, o: Point): Point => ({ x: o.x + p.x, y: o.y + p.y });

/**
 * Inks `f` round `o`, in helmets of the scale `k`. Returns where the head of a bonus shot is: it is an
 * octagram, which the match has a sprite for.
 */
export function inkFlash(
  g: Pen,
  f: Flash,
  o: Point,
  k: number,
  colours: Inks,
  hair: Hair,
): Point | null {
  switch (f.kind) {
    case 'shot':
      return inkShot(g, round(f.from, o), round(f.to, o), f.q, f.bonus, k, colours[f.side], hair);
    case 'glance':
      inkGlance(
        g,
        round(f.at, o),
        f.q,
        f.angle,
        k,
        [colours[f.side], colours[foeOf(f.side)]],
        hair,
      );
      return null;
    case 'burst':
      inkBurst(g, round(f.at, o), f.q, k, colours[f.side], hair);
      return null;
  }
}

function inkShot(
  g: Pen,
  from: Point,
  to: Point,
  q: number,
  bonus: boolean,
  k: number,
  color: number,
  hair: Hair,
): Point | null {
  const pts = etchPoints(from, to, q, k * 0.8);
  const head = pts.at(-1);
  if (head === undefined) return null;
  g.poly(
    pts.flatMap((p) => [p.x, p.y]),
    false,
  ).stroke({ width: 4 * k, color: CASING, alpha: 0.9, cap: 'round', join: 'round' });
  const width = hair(1.9 * k);
  pts.slice(1).forEach((b, i) => {
    const a = pts[i];
    if (a === undefined) return;
    g.moveTo(a.x, a.y)
      .lineTo(b.x, b.y)
      .stroke({ width, color, alpha: (i + 1) / pts.length, cap: 'round' });
  });
  if (bonus) return head;
  const d = headDirection(pts);
  const [h, w] = [5.2 * k, 3.4 * k];
  g.poly([
    head.x + d.x * h,
    head.y + d.y * h,
    head.x + d.y * w,
    head.y - d.x * w,
    head.x - d.x * h,
    head.y - d.y * h,
    head.x - d.y * w,
    head.y + d.x * w,
  ])
    .stroke({ width: 3 * k, color: CASING, join: 'round' })
    .fill(color)
    .stroke({ width: hair(1), color: INK, join: 'round' });
  return null;
}

/** The two shots cancel: both curl away and go out, ink ticks round the spot. */
function inkGlance(
  g: Pen,
  p: Point,
  q: number,
  angle: number,
  k: number,
  colours: Inks,
  hair: Hair,
): void {
  const alpha = 1 - easeOutQuad(q);
  const e = easeOut(q);
  const back = Math.cos(angle) >= 0;
  const r = 6 * k;
  for (const [way, own] of [
    [-1, colours[0]],
    [1, colours[1]],
  ] as const) {
    const c = { x: p.x, y: p.y + way * r };
    const a0 = -way * (Math.PI / 2);
    const a1 = a0 + Math.PI * 1.2 * e * (back ? -1 : 1);
    for (const [width, color] of [
      [3.6 * k, CASING],
      [hair(1.7 * k), own],
    ] as const)
      g.moveTo(c.x + r * Math.cos(a0), c.y + r * Math.sin(a0))
        .arc(c.x, c.y, r, a0, a1, back)
        .stroke({ width, color, alpha, cap: 'round' });
  }
  const r0 = (3.5 + 6 * e) * k;
  const r1 = r0 + 4.5 * k * (1 - 0.4 * q);
  for (let j = 0; j < 8; j++) {
    const a = (j * Math.PI) / 4 + Math.PI / 8;
    g.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0).lineTo(
      p.x + Math.cos(a) * r1,
      p.y + Math.sin(a) * r1,
    );
  }
  g.stroke({ width: hair(1.3 * k), color: INK, alpha, cap: 'round' });
}

/** A shot strikes: a ring of ticks, every other one in the colour of who shot. */
function inkBurst(g: Pen, p: Point, q: number, k: number, color: number, hair: Hair): void {
  const r = (6 + 13 * easeOut(q)) * k;
  const alpha = 1 - q;
  const ticks = (which: number | null): Pen => {
    for (let j = 0; j < 12; j++) {
      if (which !== null && j % 2 !== which) continue;
      const [c, n] = [Math.cos((j / 6) * Math.PI), Math.sin((j / 6) * Math.PI)];
      g.moveTo(p.x + c * r * 0.62, p.y + n * r * 0.62).lineTo(p.x + c * r, p.y + n * r);
    }
    return g;
  };
  ticks(null).stroke({ width: 3.4 * k, color: CASING, alpha: alpha * 0.8, cap: 'round' });
  ticks(0).stroke({ width: hair(1.4 * k), color: INK, alpha, cap: 'round' });
  ticks(1).stroke({ width: hair(1.4 * k), color, alpha, cap: 'round' });
}
