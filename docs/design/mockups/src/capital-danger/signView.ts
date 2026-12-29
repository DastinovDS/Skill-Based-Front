/**
 * Draws the sign of the own capital in danger: an outline all along the inside of its land, which goes on
 * along the edge of the screen where the land runs out of view, and a longer stretch of that edge once the
 * city itself is out of view, with the seal of the capital in it. The outlines are in `motifs.ts`; the band
 * of round 1 is here. A pure function of the film's tick, the camera and the stage. On the map it lies under
 * the roads, the cities, the pieces and the names; the stretch at the edge lies over everything.
 */
import { Container, Graphics } from 'pixi.js';
import type { Point } from '@client/render/camera.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { CASING, DARK_PLATE, INK, WARN } from '@client/render/style.ts';
import { easeSettle } from '@client/theme/tokens.ts';
import { cap, type SignId } from './cap.ts';
import type { Stage } from './danger.ts';
import { nearestOn, type Ring } from './land.ts';
import { CUT, EDGE, INSET, OUTLINE, PULSE, ROUND1, SEAL, TIMES } from './looks.ts';
import { MOTIFS, type Ink, type Path } from './motifs.ts';
import { clipRing, evenly, exitOf, holds, onRect, rectTrack, ringTrack, within, type Camera, type Rect, type Span, type Track } from './track.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;
const blend = (a: number, b: number, q: number): number =>
  [16, 8, 0].reduce((sum, s) => sum | (Math.round(mix((a >> s) & 255, (b >> s) & 255, q)) << s), 0);

/** How the sign stands now. */
interface Pose {
  /** How much of it is there. */
  readonly there: number;
  /** 0: broken, 1: whole. */
  readonly solid: number;
  /** The beat 0..1, `lag` parts of a period later. */
  readonly beat: (lag: number) => number;
}
type Look = Exclude<SignId, 'T0'>;

const loud = (s: Stage): boolean => s === 'coming' || s === 'fight';
const rest = (): number => 0;

/** The pose at tick `t` (ten a second): every movement is a function of its age. */
function poseAt(t: number, still: boolean): Pose | null {
  if (cap.forced !== null) return { there: 1, solid: cap.forced === 'fight' ? 1 : 0, beat: rest };
  const now = cap.danger?.at(t);
  if (now === undefined) return null;
  const age = (t - now.since) * 100;
  if (now.stage === 'calm') {
    if (!loud(now.before) || age >= TIMES.out || still) return null;
    return { there: 1 - age / TIMES.out, solid: now.before === 'fight' ? 1 : 0, beat: rest };
  }
  const grown = still ? 1 : easeSettle(clamp(age / TIMES.in));
  const solid = now.stage === 'fight' ? (loud(now.before) ? grown : 1) : now.before === 'fight' ? 1 - grown : 0;
  const wave = (ms: number, period: number): number => 0.5 - 0.5 * Math.cos((2 * Math.PI * ms) / period);
  const beat = (lag: number): number => {
    const own = wave(age + lag * PULSE[now.stage as 'coming' | 'fight'], PULSE[now.stage as 'coming' | 'fight']);
    if (!loud(now.before) || grown >= 1) return own;
    // The beat before runs out while the new one begins.
    const period = PULSE[now.before as 'coming' | 'fight'];
    return mix(wave((t - now.beforeSince) * 100 + lag * period, period), own, grown);
  };
  return { there: loud(now.before) ? 1 : grown, solid, beat: still ? rest : beat };
}

/** A sign grows and shrinks less than the map does. */
const grownBy = (zoom: number): number => Math.min(1.35, Math.max(0.8, zoom ** 0.45));

export class SignView {
  /** On the map, under the roads; at the edge of the screen, over everything. */
  private readonly under = new Container({ label: 'capital-sign' });
  private readonly over = new Container({ label: 'capital-edge' });
  private readonly g = new Graphics();
  private readonly e = new Graphics();

  constructor(
    private readonly layers: MapLayers,
    private readonly own: number,
  ) {
    this.under.addChild(this.g);
    this.over.addChild(this.e);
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
    const pose = cap.v === 'T0' || cap.land === null ? null : poseAt(t, cap.still);
    this.under.visible = this.over.visible = pose !== null;
    cap.ms = 0;
    cap.seal = cap.band = null;
    if (pose === null || cap.land === null || cap.v === 'T0') return;
    const { world } = this.layers;
    if (this.over.parent === null) world.parent?.addChild(this.over);
    const cam: Camera = { x: world.position.x, y: world.position.y, zoom: world.scale.x };
    // The layer moves with the map; the sign is drawn in css px of the screen.
    this.under.scale.set(1 / cam.zoom);
    this.under.position.set(-cam.x / cam.zoom, -cam.y / cam.zoom);
    this.under.alpha = this.over.alpha = pose.there;
    const view: Rect = { x0: 0, y0: cap.top, x1: screen.w, y1: screen.h };
    this.draw(cap.v, t, pose, cam, view, res);
    cap.ms = performance.now() - t0;
  }

  private draw(v: Look, t: number, pose: Pose, cam: Camera, view: Rect, res: number): void {
    const land = cap.land;
    if (land === null) return;
    const k = grownBy(cam.zoom);
    const beat = pose.beat(0);
    const depth = v === 'R1' ? ROUND1.map.width * k + ROUND1.swell * beat : 0;
    const size = SEAL.map * k + beat * 1.2;
    const city = { x: cam.x + land.city.x * cam.zoom, y: cam.y + land.city.y * cam.zoom };
    const rim = (d: number): Rect => ({ x0: view.x0 + d, y0: view.y0 + d, x1: view.x1 - d, y1: view.y1 - d });
    const far = clamp(Math.max(view.x0 - city.x, city.x - view.x1, view.y0 - city.y, city.y - view.y1) / EDGE.takeover);
    const color = blend(WARN, 0xffffff, 0.28 * beat);
    const inset = INSET + depth / 2 / cam.zoom;
    const r = rim(EDGE.air + depth / 2);
    // One seal at a time: with the city out of view it stands at the edge.
    const seat = far > 0 ? null : this.seat(t, cam, view, size);
    const clear = size + (v === 'R1' ? 5 : 4);

    land.line(inset).forEach((ring, i) => {
      // The line `off` px further in, and what of it is on the screen.
      const beside = (off: number): { line: Ring; clip: ReturnType<typeof clipRing> } => {
        // The land may fall into two parts further in: the line beside this one is the longest.
        const line = land.line(inset + off / cam.zoom).reduce<Ring | null>((x, y) => (x === null || y.length > x.length ? y : x), null) ?? ring;
        return { line, clip: clipRing(line, cam, rim(EDGE.air + depth / 2 + off)) };
      };
      const outer = ring.pts.map((p) => ({ x: cam.x + p.x * cam.zoom, y: cam.y + p.y * cam.zoom }));
      const clip = clipRing(ring, cam, r);
      const track = ringTrack(ring, cam);
      const mark = seat === null || i > 0 ? null : nearestOn(ring, seat.world) * cam.zoom;
      const runs: Span[] = [mark === null ? [0, track.length] : [mark + clear, mark + track.length - clear]];
      const cut = (what: readonly Span[]): Span[] => (clip.full ? [...what] : within(what, clip.ring, track.length));
      const ink: Ink = { color, solid: pose.solid, beat: pose.beat, res, k, edge: 0, ends: null, inside: (p) => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1, full: () => 1, cut };
      const round = ringPath(ring, cam, beside);
      this.lay(this.g, v, round, runs, ink, depth);
      if (v === 'R1' && pose.solid > 0) this.second(this.g, round.inner(depth / 2 + 3.4).track, clip.full ? [[0, track.length]] : clip.ring, ink);
      if (far > 0) return;
      // The city is in view, a side of its land is not: the outline closes along the edge of the screen.
      const path = rectPath(r, (off) => beside(off).clip.frame);
      for (const [a, b] of clip.frame) this.lay(this.g, v, path, [[a, b]], { ...ink, inside: (p) => holds(outer, p), cut: (what) => [...what] }, depth);
    });
    if (seat !== null) {
      const s = size * seat.there;
      if (seat.there > 0.02) this.seal(this.g, seat.at, s, { ...pose, color, res });
      cap.seal = { ...seat.at, r: s, edge: false };
    }
    if (far > 0) this.edge(v, cam, view, city, far, color, pose, res);
  }

  /** The stretch at the edge of the screen on the side of the capital, once the city is out of view. */
  private edge(v: Look, cam: Camera, view: Rect, city: Point, far: number, color: number, pose: Pose, res: number): void {
    const beat = pose.beat(0);
    const width = v === 'R1' ? mix(ROUND1.map.width, ROUND1.edge.width, far) + ROUND1.swell * beat : 0;
    const d = v === 'R1' ? EDGE.air + width / 2 : 5;
    const r: Rect = { x0: view.x0 + d, y0: view.y0 + d, x1: view.x1 - d, y1: view.y1 - d };
    const path = rectPath(r);
    const size = mix(SEAL.map + 2, SEAL.edge, far) + beat * 1.6;
    const pad = size + 6;
    const seat = (p: Point): Point => ({ x: clamp(p.x, view.x0 + pad, view.x1 - pad), y: clamp(p.y, view.y0 + pad, view.y1 - pad) });
    const out = this.beside(exitOf(r, city), r, cam, seat, size + 4, size + 4);
    const at = seat(out);
    const u = onRect(r, out);
    const half = EDGE.half * mix(0.5, 1, far);
    let [a, b] = [u - half, u + half];
    // What of the land is still on the screen closes along the edge: one stretch, not two.
    const base: Ink = { color, solid: pose.solid, beat: pose.beat, res, k: 1, edge: far, ends: null, inside: () => true, full: () => 1, cut: (what) => [...what] };
    for (const ring of cap.land?.line(INSET + width / 2 / cam.zoom) ?? [])
      for (const [c, e] of clipRing(ring, cam, r).frame) {
        const turn = [-path.length, 0, path.length].find((x) => c + x < b && e + x > a);
        if (turn === undefined) this.lay(this.e, v, path, [[c, e]], { ...base, edge: 0 }, width);
        else [a, b] = [Math.min(a, c + turn), Math.max(b, e + turn)];
      }
    // Full for most of its length, then it runs out like a swelled line.
    const full = (s: number): number => Math.sin((Math.PI / 2) * clamp(Math.min(s - a, b - s) / EDGE.runOut));
    const hole = size + 5;
    if (v !== 'R1') this.ground(path, path.corners, a, b, full, far, OUTLINE.edge.depth + 4 + beat);
    // Both arms start whole at the seal.
    this.lay(this.e, v, path, [[a, u - hole], [u + hole, b]], { ...base, full, ends: [a, b] }, width);
    if (v === 'R1' && pose.solid > 0) {
      const { track, to } = path.inner(width / 2 + 4.5);
      this.second(this.e, track, [[to(a), to(u) - size - 9], [to(u) + size + 9, to(b)]], base);
    }
    this.seal(this.e, at, size, { ...pose, color, res });
    cap.seal = { ...at, r: size, edge: true };
    const pts = path.part(a, b);
    cap.band = { x0: Math.min(at.x - size, ...pts.map((p) => p.x)), y0: Math.min(at.y - size, ...pts.map((p) => p.y)), x1: Math.max(at.x + size, ...pts.map((p) => p.x)), y1: Math.max(at.y + size, ...pts.map((p) => p.y)) };
  }

  /** The dark ground of the stretch at the edge, as deep as the frame of the interface, running out to its ends. */
  private ground(path: Path, corners: readonly number[], a: number, b: number, full: (s: number) => number, far: number, depth: number): void {
    const n = Math.max(8, Math.round((b - a) / 8));
    const all = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
    const row = [...all, ...corners.filter((c) => c > a && c < b)].sort((x, y) => x - y);
    const inner = row.map((s) => {
      const { track, to } = path.inner(-5 + (depth + 5) * full(s));
      return track.point(to(s)).at;
    });
    const outer = path.inner(-5);
    const rim = row.map((s) => outer.track.point(outer.to(s)).at);
    this.e.poly([...rim, ...inner.reverse()]).fill({ color: DARK_PLATE, alpha: CUT.edgeBed * far });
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

  /** The outline along the stretches of a path. */
  private lay(g: Graphics, v: Look, path: Path, runs: readonly Span[], ink: Ink, width: number): void {
    const real = runs.filter(([a, b]) => b - a > 8);
    if (v !== 'R1') {
      MOTIFS[v](g, path, real, ink);
      return;
    }
    const { dash, gap } = { dash: mix(ROUND1.map.dash * ink.k, ROUND1.edge.dash, ink.edge), gap: mix(ROUND1.map.gap * ink.k, ROUND1.edge.gap, ink.edge) };
    this.band(g, path, ink.cut(real.flatMap(([a, b]) => evenly(a, b, dash, gap * (1 - ink.solid)))), width, ink);
  }

  /** Round 1: a band with a dark casing, hollow where it is broken. */
  private band(g: Graphics, track: Track, all: readonly Span[], width: number, { color, solid }: Ink): void {
    // The rest of a dash cut by the screen is no dash: too short to be hollow.
    const spans = solid < 1 ? all.filter(([a, b]) => b - a > width + 8) : all;
    const trace = (grow: number): Graphics => {
      for (const [a, b] of spans) {
        if (b - a + 2 * grow < 1) continue;
        track.part(a - grow, b + grow).forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      }
      return g;
    };
    trace(ROUND1.case).stroke({ width: width + 2 * ROUND1.case, color: CASING, alpha: 0.9, join: 'round' });
    trace(0).stroke({ width, color, join: 'round' });
    const wall = Math.max(ROUND1.wall, width / 4);
    if (solid < 1) trace(-wall).stroke({ width: Math.max(0, width - 2 * wall), color: DARK_PLATE, alpha: 1 - solid, join: 'round' });
  }

  /** Round 1: the second, thin line a fight adds inside the band. */
  private second(g: Graphics, track: Track, spans: readonly Span[], { color, solid, res }: Ink): void {
    const trace = (): Graphics => {
      for (const [a, b] of spans) if (b - a > 2) track.part(a, b).forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      return g;
    };
    trace().stroke({ width: 3, color: CASING, alpha: 0.55 * solid, join: 'round' });
    trace().stroke({ width: Math.max(1.2, 1 / res), color, alpha: 0.9 * solid, join: 'round' });
  }

  /** Where the seal stands at tick `t`: the first free place of the land wholly on the screen, off the roads the enemy comes by. */
  private seat(t: number, cam: Camera, view: Rect, size: number): { world: Point; at: Point; there: number } | null {
    const { land, danger } = cap;
    if (land === null) return null;
    const { ways, since, before } = danger === null ? { ways: [], since: -100, before: null } : danger.waysAt(t);
    const place = (busy: readonly number[]): { world: Point; at: Point } | null => {
      for (const world of land.spots(INSET + 5, busy)) {
        const at = { x: cam.x + world.x * cam.zoom, y: cam.y + world.y * cam.zoom };
        const pad = size + 14;
        if (at.x > view.x0 + pad && at.x < view.x1 - pad && at.y > view.y0 + pad && at.y < view.y1 - pad) return { world, at };
      }
      return null;
    };
    const now = place(ways);
    const age = (t - since) * 100;
    const old = before === null || cap.still || age >= TIMES.out + TIMES.in ? null : place(before);
    if (now === null || old === null || (old.world.x === now.world.x && old.world.y === now.world.y)) return now === null ? null : { ...now, there: 1 };
    // It moves out of the way of a fight: gone at the one place, then there at the other.
    return age < TIMES.out ? { ...old, there: 1 - age / TIMES.out } : { ...now, there: easeSettle((age - TIMES.out) / TIMES.in) };
  }

  /** The capital as it stands on the map when nobody is in it: the disc in the own colour with the star, in a fine
   * ring that is broken or whole like the outline. */
  private seal(g: Graphics, { x, y }: Point, size: number, { color, solid, res }: { color: number; solid: number; res: number }): void {
    if (size < 1) return;
    const line = cap.v === 'R1' ? mix(1.8, 3.4, solid) : Math.max(1.3 / res, size > 18 ? 2 : 1.6);
    g.circle(x, y, size + 3.2).fill({ color: CASING, alpha: 0.92 });
    if (cap.v === 'R1') g.circle(x, y, size).stroke({ width: line, color });
    else {
      const [n, open] = [6, 0.3 * (1 - solid)];
      for (let i = 0; i < n; i++) {
        const a = ((i + open / 2) * 2 * Math.PI) / n - Math.PI / 2;
        const b = ((i + 1 - open / 2) * 2 * Math.PI) / n - Math.PI / 2;
        g.moveTo(x + Math.cos(a) * size, y + Math.sin(a) * size).arc(x, y, size, a, b);
      }
      g.stroke({ width: line, color });
    }
    const r = size * 0.76;
    g.circle(x, y, r).fill(this.own);
    g.star(x, y + r * 0.04, 5, r * 0.74, r * 0.33, -Math.PI / 2)
      .fill(DARK_PLATE)
      .stroke({ width: Math.max(1, 1 / res), color: INK, join: 'miter' });
  }
}

/** The outline round the land as a path. */
function ringPath(ring: Ring, cam: Camera, beside: (off: number) => { line: Ring; clip: ReturnType<typeof clipRing> }): Path {
  const from = ringTrack(ring, cam);
  return {
    ...from,
    inner: (off) => {
      const { line, clip } = beside(off);
      const track = ringTrack(line, cam);
      const to = (s: number): number => {
        const { at } = from.point(s);
        return nearestOn(line, { x: (at.x - cam.x) / cam.zoom, y: (at.y - cam.y) / cam.zoom }) * cam.zoom;
      };
      return {
        track,
        // A whole turn stays a whole turn.
        to: (s) => (Math.abs(s - from.length) < 0.01 ? to(0) + track.length : to(s)),
        cut: (what) => (clip.full ? what : within(what, clip.ring, track.length)),
      };
    },
  };
}

/** The frame of the screen as a path; `land`: the stretches of the frame `off` px further in that lie in the land. */
function rectPath(r: Rect, land?: (off: number) => readonly Span[]): Path & { corners: readonly number[] } {
  const track = rectTrack(r);
  const [w, h] = [r.x1 - r.x0, r.y1 - r.y0];
  return {
    ...track,
    corners: [-2 * w - 2 * h, 0, 2 * w + 2 * h].flatMap((t) => [t, t + w, t + w + h, t + 2 * w + h]),
    inner: (off) => {
      const i: Rect = { x0: r.x0 + off, y0: r.y0 + off, x1: r.x1 - off, y1: r.y1 - off };
      const inside = rectTrack(i);
      return {
        track: inside,
        cut: (what) => (land === undefined ? what : within(what, land(off), inside.length)),
        // Side by side, so it may run past the corner where the frame begins.
        to: (s) => {
          const turn = Math.floor(s / track.length);
          const { at } = track.point(s);
          return turn * inside.length + onRect(i, off < 0 ? push(r, i, at) : { x: clamp(at.x, i.x0, i.x1), y: clamp(at.y, i.y0, i.y1) });
        },
      };
    },
  };
}
/** A place on `r` moved out to `i` round it; a corner goes to the corner. */
const push = (r: Rect, i: Rect, p: Point): Point => ({
  x: p.x <= r.x0 + 0.01 ? i.x0 : p.x >= r.x1 - 0.01 ? i.x1 : p.x,
  y: p.y <= r.y0 + 0.01 ? i.y0 : p.y >= r.y1 - 0.01 ? i.y1 : p.y,
});
