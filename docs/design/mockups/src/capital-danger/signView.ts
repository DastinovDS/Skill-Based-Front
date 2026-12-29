/**
 * Draws the sign of the own capital in danger: a line all along the inside of its land, which goes on
 * along the edge of the screen where the land runs out of view, and a longer, heavier stretch of that edge
 * with the mark of the capital once the city itself is out of view. A pure function of the film's tick, the
 * camera and the stage. On the map it lies under the roads, the cities, the pieces and the names; the
 * stretch at the edge lies over everything.
 */
import { Container, Graphics, Text } from 'pixi.js';
import type { Point } from '@client/render/camera.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { CASING, DARK_PLATE, INK, WARN } from '@client/render/style.ts';
import { easeSettle } from '@client/theme/tokens.ts';
import { cap, type SignId } from './cap.ts';
import type { Stage } from './danger.ts';
import { crossings, nearestOn, type Ring } from './land.ts';
import { CASE, EDGE, INSET, LINE, PLATE, PULSE, SEAL, TIMES, WALL } from './looks.ts';
import { clipRing, dashes, evenly, exitOf, onRect, rectTrack, ringTrack, within, type Camera, type Rect, type Span, type Track } from './track.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;
const blend = (a: number, b: number, q: number): number =>
  [16, 8, 0].reduce((sum, s) => sum | (Math.round(mix((a >> s) & 255, (b >> s) & 255, q)) << s), 0);

/** How the sign stands now. */
interface Pose {
  /** How much of it is there. */
  readonly there: number;
  /** 0: broken and hollow, 1: whole and solid. */
  readonly solid: number;
  /** The beat, 0..1. */
  readonly beat: number;
  readonly quiet: boolean;
}

type Look = Exclude<SignId, 'T0'>;
interface Brush {
  readonly color: number;
  readonly pose: Pose;
  readonly res: number;
  /** Where the mark at the edge breaks the band: its place and half the opening. */
  readonly hole?: readonly [number, number] | null;
}
/** The measures of the band now, css px. */
interface Weight {
  readonly width: number;
  readonly dash: number;
  readonly gap: number;
  readonly mark: number;
}

const loud = (s: Stage): boolean => s === 'coming' || s === 'fight';

/** The pose at tick `t` (ten a second): every movement is a function of its age. */
function poseAt(t: number, still: boolean): Pose | null {
  if (cap.forced !== null) return { there: 1, solid: cap.forced === 'fight' ? 1 : 0, beat: 0, quiet: cap.forced === 'empty' };
  const now = cap.danger?.at(t);
  if (now === undefined) return null;
  const age = (t - now.since) * 100;
  if (now.stage === 'calm') {
    if (!loud(now.before) || age >= TIMES.out || still) return null;
    return { there: 1 - age / TIMES.out, solid: now.before === 'fight' ? 1 : 0, beat: 0, quiet: false };
  }
  const grown = still ? 1 : easeSettle(clamp(age / TIMES.in));
  if (now.stage === 'empty') return { there: grown, solid: 0, beat: 0, quiet: true };
  const solid = now.stage === 'fight' ? (loud(now.before) ? grown : 1) : now.before === 'fight' ? 1 - grown : 0;
  const wave = (ms: number, period: number): number => 0.5 - 0.5 * Math.cos((2 * Math.PI * ms) / period);
  let beat = wave(age, PULSE[now.stage]);
  // The beat before runs out while the new one begins.
  if (loud(now.before) && grown < 1) beat = mix(wave((t - now.beforeSince) * 100, PULSE[now.before as 'coming' | 'fight']), beat, grown);
  return { there: loud(now.before) ? 1 : grown, solid, beat: still ? 0 : beat, quiet: false };
}

/** A sign grows and shrinks less than the map does. */
const grownBy = (zoom: number): number => Math.min(1.35, Math.max(0.8, zoom ** 0.45));

export class SignView {
  /** On the map, under the roads; at the edge of the screen, over everything. */
  private readonly under = new Container({ label: 'capital-sign' });
  private readonly over = new Container({ label: 'capital-edge' });
  private readonly g = new Graphics();
  private readonly e = new Graphics();
  private readonly words: readonly Text[];

  constructor(
    private readonly layers: MapLayers,
    private readonly own: number,
  ) {
    const word = (): Text => new Text({ text: 'CAPITAL', style: { fontFamily: 'EB Garamond', fontWeight: '700', fontSize: 17, letterSpacing: 2.2, fill: 0xffffff }, visible: false, anchor: 0.5 });
    this.words = [word(), word()];
    this.under.addChild(this.g, this.words[0] as Text);
    this.over.addChild(this.e, this.words[1] as Text);
    layers.layer.territory.addChild(this.under);
  }

  destroy(): void {
    this.under.destroy({ children: true });
    this.over.destroy({ children: true });
  }

  update(t: number, screen: { w: number; h: number }, res: number): void {
    const t0 = performance.now();
    this.g.clear();
    this.e.clear();
    for (const w of this.words) w.visible = false;
    const pose = cap.v === 'T0' || cap.land === null ? null : poseAt(t, cap.still);
    this.under.visible = this.over.visible = pose !== null;
    cap.ms = 0;
    if (pose === null || cap.land === null || cap.v === 'T0') return;
    const { world } = this.layers;
    if (this.over.parent === null) world.parent?.addChild(this.over);
    const cam: Camera = { x: world.position.x, y: world.position.y, zoom: world.scale.x };
    // The layer moves with the map; the sign is drawn in css px of the screen.
    this.under.scale.set(1 / cam.zoom);
    this.under.position.set(-cam.x / cam.zoom, -cam.y / cam.zoom);
    this.under.alpha = this.over.alpha = pose.there;
    const view: Rect = { x0: 0, y0: cap.top, x1: screen.w, y1: screen.h };
    this.draw(cap.v, pose, cam, view, res);
    cap.ms = performance.now() - t0;
  }

  private draw(v: Look, pose: Pose, cam: Camera, view: Rect, res: number): void {
    const land = cap.land;
    if (land === null) return;
    const k = grownBy(cam.zoom);
    const brush = { color: blend(WARN, 0xffffff, 0.22 * pose.beat), pose, res };
    const swell = PULSE.swell * pose.beat;
    const base = LINE.map;
    const w: Weight = { width: (pose.quiet ? base.quiet : base.width) * k + swell, dash: base.dash * k, gap: gapOf(base.gap * k, pose), mark: base.mark * k * (pose.quiet ? 0.75 : 1) + swell * 0.4 };
    const seal = SEAL.map * k + swell * 0.5;
    const city = { x: cam.x + land.city.x * cam.zoom, y: cam.y + land.city.y * cam.zoom };
    const rim = (d: number): Rect => ({ x0: view.x0 + d, y0: view.y0 + d, x1: view.x1 - d, y1: view.y1 - d });
    const far = clamp(Math.max(view.x0 - city.x, city.x - view.x1, view.y0 - city.y, city.y - view.y1) / EDGE.takeover);
    // The outer side of the band stays where it is, the beat swells inwards.
    const depth = w.width / 2;
    const r = rim(EDGE.air + depth);

    for (const ring of pose.quiet || pose.solid === 0 ? [] : land.line(INSET + (w.width + 3.4) / cam.zoom)) {
      const clip = clipRing(ring, cam, rim(EDGE.air + w.width + 3.4));
      this.rule(this.g, ringTrack(ring, cam), clip.full ? [[0, ring.length * cam.zoom]] : clip.ring, brush);
      if (far === 0) this.rule(this.g, rectTrack(rim(EDGE.air + w.width + 3.4)), clip.frame, brush);
    }
    for (const ring of land.line(INSET + depth / cam.zoom)) {
      const clip = clipRing(ring, cam, r);
      const track = ringTrack(ring, cam);
      const seen = clip.full ? null : clip.ring;
      const cross = crossings(ring, land.city, land.roads).map((s) => s * cam.zoom);
      // One mark at a time: with the city out of view it stands at the edge.
      const spot = v === 'C' && far === 0 ? this.spot(cam, view, 2 * seal, 2 * seal, false) : null;
      const marks = v === 'C' ? (spot === null ? [] : [nearestOn(ring, spot.world) * cam.zoom]) : v === 'A' ? starsOn(ring, cam, cross) : [];
      this.lay(this.g, v, track, [0, track.length], marks, seen, w, v === 'C' ? seal : w.mark, brush, true);
      if (v === 'B' && far === 0) {
        const [pw, ph] = [PLATE.w * k, PLATE.h * k];
        const at = this.spot(cam, view, pw, ph, true)?.at;
        if (at !== undefined) this.plate(this.g, this.words[0] as Text, at, k, brush);
      }
      if (far > 0) continue;
      // The city is in view, a side of its land is not: the line closes along the edge of the screen.
      const frame = rectTrack(r);
      const lone = marks.length > 0 && !marks.some((s) => shown(s, seen, track.length));
      for (const [a, b] of clip.frame) this.lay(this.g, v, frame, [a, b], (v === 'A' || v === 'C') && lone && b - a > 120 ? [(a + b) / 2] : [], null, w, v === 'C' ? seal : w.mark, brush, false);
    }
    if (far > 0) this.edge(v, cam, view, city, far, swell, brush);
  }

  /** The stretch at the edge of the screen on the side of the capital, once the city is out of view. */
  private edge(v: Look, cam: Camera, view: Rect, city: Point, far: number, swell: number, brush: Brush): void {
    const { pose } = brush;
    const [near, full] = [LINE.map, LINE.edge];
    const width = mix(pose.quiet ? near.quiet : near.width, pose.quiet ? full.quiet : full.width, far) + swell;
    const w: Weight = { width, dash: full.dash, gap: gapOf(full.gap, pose), mark: full.mark * (pose.quiet ? 0.75 : 1) + swell * 0.4 };
    const d = EDGE.air + width / 2;
    const r: Rect = { x0: view.x0 + d, y0: view.y0 + d, x1: view.x1 - d, y1: view.y1 - d };
    const track = rectTrack(r);
    const size = v === 'C' ? SEAL.edge + swell * 0.5 : w.mark;
    const tip = width / 2 + 4 + PLATE.tip;
    const pad = size + EDGE.air + 3;
    // Where the mark stands for a place on the edge, and how far it reaches from there.
    const [hw, hh] = v === 'B' ? [(PLATE.w * PLATE.edge) / 2, (PLATE.h * PLATE.edge) / 2] : [size, size];
    const seat = (p: Point): Point =>
      v === 'B' ? { x: clamp(p.x, r.x0 + hw + tip, r.x1 - hw - tip), y: clamp(p.y, r.y0 + hh + tip, r.y1 - hh - tip) } : { x: clamp(p.x, view.x0 + pad, view.x1 - pad), y: clamp(p.y, view.y0 + pad, view.y1 - pad) };
    const out = this.beside(exitOf(r, city), r, cam, seat, hw + 4, hh + 4);
    const at = seat(out);
    const u = onRect(r, out);
    const half = EDGE.half * (pose.quiet ? 0.55 : 1) * mix(0.5, 1, far);
    let [a, b] = [u - half, u + half];
    // What of the land is still on the screen closes along the edge: one stretch, not two.
    for (const ring of cap.land?.line(INSET + width / 2 / cam.zoom) ?? [])
      for (const [c, e] of clipRing(ring, cam, r).frame) {
        const turn = [-track.length, 0, track.length].find((x) => c + x < b && e + x > a);
        if (turn === undefined) this.lay(this.e, v, track, [c, e], [], null, w, 0, brush, false);
        else [a, b] = [Math.min(a, c + turn), Math.max(b, e + turn)];
      }
    const marks = v === 'A' || v === 'C' ? [u] : [];
    this.lay(this.e, v, track, [a, b], [], null, w, 0, { ...brush, hole: marks.length === 0 ? null : [u, size + 5] }, false, u);
    if (!pose.quiet && pose.solid > 0) {
      const i = d + width / 2 + 4.5;
      const inner: Rect = { x0: view.x0 + i, y0: view.y0 + i, x1: view.x1 - i, y1: view.y1 - i };
      const shift = onRect(inner, { x: clamp(out.x, inner.x0, inner.x1), y: clamp(out.y, inner.y0, inner.y1) }) - u;
      const cut = v === 'B' ? 0 : size + 9;
      this.rule(this.e, rectTrack(inner), cut === 0 ? [[a + shift, b + shift]] : [[a + shift, u + shift - cut], [u + shift + cut, b + shift]], brush);
    }
    if (v === 'A') this.star(this.e, at, size, brush);
    if (v === 'C') this.seal(this.e, at, size, brush);
    if (v === 'B') {
      // Its tip stands on the band and points out: the word names what lies there, not the city beside it.
      const way = out.x <= r.x0 ? { x: -1, y: 0 } : out.x >= r.x1 ? { x: 1, y: 0 } : { x: 0, y: out.y <= r.y0 ? -1 : 1 };
      this.plate(this.e, this.words[1] as Text, at, PLATE.edge, brush, way);
    }
  }

  /** The place on the edge nearest to `out`, up to 80 px along it, where the mark covers no city and no name. */
  private beside(out: Point, r: Rect, cam: Camera, seat: (p: Point) => Point, hw: number, hh: number): Point {
    const k = grownBy(cam.zoom);
    const boxes = cap.places.flatMap((n) => {
      const [x, y] = [cam.x + n.x * cam.zoom, cam.y + n.y * cam.zoom];
      // At the fit zoom a province has no name.
      const named = n.city || cam.zoom >= 0.8;
      const half = n.name.length * 4 + (n.city ? 26 : 2);
      return [{ x, y, hw: 30 * k, hh: 30 * k }, ...(named ? [{ x, y: y + 53 * k, hw: half, hh: 11 }] : [])];
    });
    const free = (p: Point): boolean => {
      const s = seat(p);
      return boxes.every((b) => Math.abs(b.x - s.x) > b.hw + hw || Math.abs(b.y - s.y) > b.hh + hh);
    };
    const upright = out.x <= r.x0 || out.x >= r.x1;
    for (let d = 0; d <= 80; d += 2)
      for (const s of [d, -d]) {
        const p = upright ? { x: out.x, y: clamp(out.y + s, r.y0, r.y1) } : { x: clamp(out.x + s, r.x0, r.x1), y: out.y };
        if (free(p)) return p;
      }
    return out;
  }

  /**
   * The sign along the stretch `span` of a track with its marks, cut to `seen`. The dashes come out even
   * between the marks; `from`: where they start from both ways when there is no mark (the edge).
   */
  private lay(g: Graphics, v: Look, track: Track, span: Span, marks: readonly number[], seen: readonly Span[] | null, w: Weight, size: number, brush: Brush, closed: boolean, from?: number): void {
    const cut = (what: Span[]): Span[] => (seen === null ? what : within(what, seen, track.length));
    const clear = size + 5;
    let parts: Span[];
    if (from !== undefined) {
      const c = brush.hole?.[1] ?? w.gap / 2;
      parts = [...evenly(span[0], from - c, w.dash, w.gap), ...evenly(from + c, span[1], w.dash, w.gap)];
    } else if (marks.length === 0) parts = closed ? evenly(span[0], span[1] - w.gap, w.dash, w.gap) : evenly(span[0], span[1], w.dash, w.gap);
    else if (closed) parts = dashes(marks, track.length, clear, w.dash, w.gap);
    else parts = [...evenly(span[0], (marks[0] as number) - clear, w.dash, w.gap), ...evenly((marks[0] as number) + clear, span[1], w.dash, w.gap)];
    this.band(g, track, cut(parts), w.width, brush);
    for (const s of marks) {
      if (!shown(s, seen, track.length)) continue;
      const { at } = track.point(s);
      if (v === 'C') this.seal(g, at, size, brush);
      else this.star(g, at, size, brush);
    }
  }

  /** The band along stretches of a track: a dark casing, the amber, hollow where it is broken. */
  private band(g: Graphics, track: Track, all: readonly Span[], width: number, { color, pose, res }: Brush): void {
    // The rest of a dash cut by the screen is no dash: too short to be hollow.
    const spans = pose.solid < 1 && !pose.quiet ? all.filter(([a, b]) => b - a > width + 8) : all;
    const trace = (grow: number): Graphics => {
      for (const [a, b] of spans) {
        if (b - a + 2 * grow < 1) continue;
        track.part(a - grow, b + grow).forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      }
      return g;
    };
    if (pose.quiet) {
      trace(1).stroke({ width: width + 2.4, color: CASING, alpha: 0.6, join: 'round' });
      trace(0).stroke({ width: Math.max(width, 1 / res), color, alpha: 0.85, join: 'round' });
      return;
    }
    trace(CASE).stroke({ width: width + 2 * CASE, color: CASING, alpha: 0.9, join: 'round' });
    trace(0).stroke({ width, color, join: 'round' });
    const wall = Math.max(WALL, width / 4);
    if (pose.solid < 1) trace(-wall).stroke({ width: Math.max(0, width - 2 * wall), color: DARK_PLATE, alpha: 1 - pose.solid, join: 'round' });
  }

  /** The second, thin line a fight adds inside the band: the double frame of the interface. */
  private rule(g: Graphics, track: Track, spans: readonly Span[], { color, pose, res }: Brush): void {
    const trace = (): Graphics => {
      for (const [a, b] of spans) if (b - a > 2) track.part(a, b).forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      return g;
    };
    trace().stroke({ width: 3, color: CASING, alpha: 0.55 * pose.solid, join: 'round' });
    trace().stroke({ width: Math.max(1.2, 1 / res), color, alpha: 0.9 * pose.solid, join: 'round' });
  }

  /** The first of the places for one large mark that is wholly on the screen, `w` by `h` css px. */
  private spot(cam: Camera, view: Rect, w: number, h: number, level: boolean): { world: Point; at: Point } | null {
    for (const world of cap.land?.spots(INSET + 3, level) ?? []) {
      const at = { x: cam.x + world.x * cam.zoom, y: cam.y + world.y * cam.zoom };
      const pad = 14;
      if (at.x > view.x0 + w / 2 + pad && at.x < view.x1 - w / 2 - pad && at.y > view.y0 + h / 2 + pad && at.y < view.y1 - h / 2 - pad) return { world, at };
    }
    return null;
  }

  /** The star of a capital: hollow while they come, solid in a fight. */
  private star(g: Graphics, at: Point, size: number, { color, pose, res }: Brush): void {
    const shape = (r: number): Graphics => g.star(at.x, at.y + size * 0.06, 5, r, r * 0.45, -Math.PI / 2);
    const line = Math.max(1.4, size * 0.14);
    shape(size).fill({ color: CASING, alpha: 0.9 }).stroke({ width: 2 * CASE + line, color: CASING, alpha: 0.9, join: 'round' });
    shape(size).fill(blend(DARK_PLATE, color, pose.solid));
    shape(size).stroke({ width: Math.max(line, 1 / res), color, join: 'miter' });
  }

  /** The capital as it stands on the map when nobody is in it: the disc in the own colour with the star. */
  private seal(g: Graphics, { x, y }: Point, size: number, { color, pose, res }: Brush): void {
    g.circle(x, y, size + CASE + 1.6).fill({ color: CASING, alpha: 0.92 });
    g.circle(x, y, size).stroke({ width: pose.quiet ? 1.4 : mix(1.8, 3.4, pose.solid), color });
    const r = size * 0.76;
    g.circle(x, y, r).fill(this.own);
    g.star(x, y + r * 0.04, 5, r * 0.74, r * 0.33, -Math.PI / 2)
      .fill(DARK_PLATE)
      .stroke({ width: Math.max(1, 1 / res), color: INK, join: 'miter' });
  }

  /** The word on its plate; `way`: with a tip on that side. */
  private plate(g: Graphics, word: Text, at: Point, k: number, { color, pose, res }: Brush, way?: Point): void {
    const [w, h] = [(PLATE.w * k) / 2, (PLATE.h * k) / 2];
    const shape = (): Graphics => {
      const tip = way === undefined ? null : { x: at.x + way.x * (w + PLATE.tip), y: at.y + way.y * (h + PLATE.tip) };
      const at4 = [
        { x: at.x - w, y: at.y - h },
        { x: at.x + w, y: at.y - h },
        { x: at.x + w, y: at.y + h },
        { x: at.x - w, y: at.y + h },
      ];
      // The side after corner i: top, right, bottom, left; an upright tip is no broader than the plate is high.
      const side = way === undefined ? -1 : way.y < 0 ? 0 : way.x > 0 ? 1 : way.y > 0 ? 2 : 3;
      const foot = way?.x === 0 ? [{ x: tip?.x ?? 0, y: at.y + way.y * h }] : [];
      const points = at4.flatMap((p, i) => {
        if (i !== side || tip === null) return [p];
        const [f] = foot;
        return f === undefined ? [p, tip] : [p, { x: f.x - (side === 0 ? h : -h), y: f.y }, tip, { x: f.x + (side === 0 ? h : -h), y: f.y }];
      });
      return g.poly(points);
    };
    shape().fill({ color: CASING, alpha: 0.92 }).stroke({ width: 4.8, color: CASING, alpha: 0.92, join: 'miter' });
    shape().fill(blend(DARK_PLATE, color, pose.solid));
    shape().stroke({ width: pose.quiet ? 1 : 1.6, color, alignment: 1 });
    word.visible = true;
    word.position.set(at.x + 1.1 * k, at.y - 0.5);
    word.scale.set(k);
    word.resolution = Math.ceil(res * 2);
    word.tint = pose.solid > 0.5 ? DARK_PLATE : color;
  }
}

const gapOf = (gap: number, pose: Pose): number => (pose.quiet ? 0 : gap * (1 - pose.solid));

const shown = (s: number, seen: readonly Span[] | null, length: number): boolean =>
  seen === null || seen.some(([a, b]) => [s - length, s, s + length].some((x) => x > a + 4 && x < b - 4));

/** The stars of the ring: the same places of the map at every camera, twice as many close by, none on a road. */
function starsOn(ring: Ring, cam: Camera, cross: readonly number[]): number[] {
  const length = ring.length * cam.zoom;
  const base = Math.max(3, Math.round(ring.length / 190));
  const n = base * 2 ** Math.max(0, Math.round(Math.log2(length / base / 190)));
  const free = 24;
  return Array.from({ length: n }, (_, i) => {
    const s = (i * length) / n;
    const near = cross.flatMap((c) => [c - length, c, c + length]).find((c) => Math.abs(c - s) < free);
    return near === undefined ? s : s < near ? near - free : near + free;
  }).sort((a, b) => a - b);
}
