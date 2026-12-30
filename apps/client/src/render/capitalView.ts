/**
 * The sign of the own capital in danger (#1089, ui-style 89 and 92): the outline 3 Rays inside its land with
 * the seal of the capital on it; where the land runs out of view the outline closes along the edge of the
 * screen, and once the city itself is out of view a longer band stands on that edge with the seal in it.
 * On the map it lies under the roads, the cities, the pieces and the names; the band lies over the map.
 *
 * The outline is drawn once for a step of the beat and a place of the camera and kept (`Steps`): while the
 * camera rests nothing is drawn, a frame only shows another step. The seal is a baked sprite.
 */
import { Container, Graphics, GraphicsContext } from 'pixi.js';
import type { BakedSprite, SpriteCache } from './bake.ts';
import { sealRingSpec, sealSpec } from './capitalShapes.ts';
import type { Point } from './camera.ts';
import { nearestOn, type CapitalLand } from './capitalLand.ts';
import {
  clamp,
  clearOf,
  DangerClock,
  EDGE,
  edgePlace,
  INSET,
  mix,
  SEAL,
  SealSeat,
  signScale,
  stripsBox,
  type EdgePlace,
  type Moment,
  type Pose,
  RAYS,
} from './capitalLayout.ts';
import { amberAt, drawPlate, drawRays, type Ink } from './capitalRays.ts';
import {
  clipRing,
  holds,
  rectPath,
  ringPath,
  shrink,
  type Eye,
  type Span,
} from './capitalTrack.ts';
import type { Box } from './lineWait.ts';

/** The steps of a beat from its least to its most: 2.5 px in steps of 0.2 px. */
const STEPS = 12;
/** The seal stands a little further in than the rule, world units. */
const SEAL_INSET = INSET + 5;
/** The air of the seal to what else stands on the map, px. */
const SEAL_ROOM = 10;

/** The outline at every step of the beat, drawn when it is first shown. */
class Steps {
  readonly view: Graphics;
  private readonly kept: { readonly context: GraphicsContext; key: string }[] = [];

  constructor(label: string) {
    this.view = new Graphics({ label });
  }

  show(key: string, beat: number, draw: (g: GraphicsContext, beat: number) => void): void {
    const step = Math.round(beat * STEPS);
    const kept = (this.kept[step] ??= { context: new GraphicsContext(), key: '' });
    if (kept.key !== key) {
      kept.key = key;
      kept.context.clear();
      draw(kept.context, step / STEPS);
    }
    if (this.view.context !== kept.context) this.view.context = kept.context;
    this.view.visible = true;
  }

  destroy(): void {
    this.view.destroy();
    // A step never shown leaves a hole in the list.
    for (const kept of Object.values(this.kept)) kept.context.destroy();
  }
}

/** The disc of an empty capital with its star in a ring that is broken or whole like the outline. */
class Seal {
  readonly root = new Container({ label: 'capital-seal' });
  private readonly broken: BakedSprite;
  private readonly whole: BakedSprite;

  constructor(
    cache: SpriteCache,
    color: number,
    /** The radius it is baked at. */
    private readonly size: number,
  ) {
    this.root.addChild(cache.sprite(sealSpec(size, color)));
    this.broken = this.root.addChild(cache.sprite(sealRingSpec(size, false)));
    this.whole = this.root.addChild(cache.sprite(sealRingSpec(size, true)));
  }

  show({ x, y }: Point, size: number, { solid, beat }: Pose): void {
    this.root.visible = size > 1;
    this.root.position.set(x, y);
    this.root.scale.set(size / this.size);
    this.broken.tint = this.whole.tint = amberAt(beat);
    this.broken.visible = solid < 1;
    this.whole.visible = solid > 0;
    this.whole.alpha = solid;
  }
}

/** What a frame tells the sign. */
export interface CapitalFrame extends Moment {
  /** The ways the enemy is seen to come by, from the capital (radians), and where it may have come from. */
  readonly ways: readonly number[];
  readonly guess: readonly number[];
  /** What stands round the capital, px of the map (world units times the zoom). */
  readonly signs: readonly Box[];
  /** The cities and the names of the map, for the seal at the edge, px of the map. */
  readonly places: readonly Box[];
  readonly eye: Eye;
  /** What the interface leaves free of the canvas. */
  readonly screen: Box;
  /** The interface scale the strips of the alerts are drawn at. */
  readonly hudScale: number;
  /** Device px a CSS px. */
  readonly resolution: number;
}

export class CapitalView {
  /** On the map, one unit a CSS px, the capital in the middle. */
  private readonly under = new Container({ label: 'capital-sign', eventMode: 'none' });
  /** At the edge of the screen, CSS px. */
  private readonly over = new Container({ label: 'capital-edge', eventMode: 'none' });
  private readonly outline = new Steps('capital-outline');
  private readonly band = new Steps('capital-band');
  private readonly mapSeal: Seal;
  private readonly edgeSeal: Seal;
  private readonly clock = new DangerClock();
  private readonly seat = new SealSeat();
  /** The ways the enemy has come by since the danger began. */
  private ways: readonly number[] = [];
  private boxes: readonly Box[] = [];
  private land: CapitalLand | null = null;

  constructor(
    /** The layer under the roads, and what lies over the whole map. */
    map: Container,
    stage: Container,
    cache: SpriteCache,
    color: number,
    /** The land of the capital, found when the first danger comes. */
    private readonly makeLand: () => CapitalLand,
  ) {
    this.mapSeal = new Seal(cache, color, SEAL.map);
    this.edgeSeal = new Seal(cache, color, SEAL.edge);
    this.under.addChild(this.outline.view, this.mapSeal.root);
    this.over.addChild(this.band.view, this.edgeSeal.root);
    this.under.visible = this.over.visible = false;
    map.addChild(this.under);
    stage.addChild(this.over);
  }

  destroy(): void {
    this.outline.destroy();
    this.band.destroy();
    this.under.destroy({ children: true });
    this.over.destroy({ children: true });
  }

  /** The seal at the edge and the band on each side it lies on, CSS px of the canvas; empty: none stands there. */
  get bandBoxes(): readonly Box[] {
    return this.boxes;
  }

  update(frame: CapitalFrame): void {
    const pose = this.clock.step(frame);
    this.under.visible = this.over.visible = pose !== null;
    this.boxes = [];
    if (pose === null) {
      this.ways = [];
      this.seat.reset();
      return;
    }
    if (frame.jump) {
      this.ways = [];
      this.seat.reset();
    }
    this.learn(frame);
    const land = (this.land ??= this.makeLand());
    const { eye, screen } = frame;
    const city = { x: eye.x + land.city.x * eye.zoom, y: eye.y + land.city.y * eye.zoom };
    const off = Math.max(
      screen.x0 - city.x,
      city.x - screen.x1,
      screen.y0 - city.y,
      city.y - screen.y1,
    );
    const far = clamp(off / EDGE.takeover);
    this.under.alpha = this.over.alpha = pose.there;
    this.under.position.set(land.city.x, land.city.y);
    this.under.scale.set(1 / eye.zoom);
    this.drawLand(land, frame, pose, far > 0);
    if (far > 0) this.drawEdge(land, frame, pose, city, far);
    else this.band.view.visible = this.edgeSeal.root.visible = false;
  }

  /** A fight nobody was seen coming to: they came from a city of theirs next to it. */
  private learn({ danger, ways, guess }: CapitalFrame): void {
    if (danger === 'none') return;
    const seen = ways.length > 0 || this.ways.length > 0 ? ways : guess;
    const fresh = seen.filter((w) => !this.ways.some((known) => Math.abs(known - w) < 0.01));
    if (fresh.length > 0) this.ways = [...this.ways, ...fresh];
  }

  /** Round the land; `away`: the city is off the screen, what is seen of the land has no seal. */
  private drawLand(land: CapitalLand, frame: CapitalFrame, pose: Pose, away: boolean): void {
    const { zoom } = frame.eye;
    // Drawn from the capital on, so the picture is the same wherever the camera stands.
    const eye: Eye = { x: -land.city.x * zoom, y: -land.city.y * zoom, zoom };
    const [dx, dy] = [frame.eye.x - eye.x, frame.eye.y - eye.y];
    const screen = {
      x0: frame.screen.x0 - dx,
      y0: frame.screen.y0 - dy,
      x1: frame.screen.x1 - dx,
      y1: frame.screen.y1 - dy,
    };
    const scale = signScale(zoom);
    const size = SEAL.map * scale;
    const onMap = (p: Point): Point => ({ x: p.x * zoom, y: p.y * zoom });
    const near = (p: Point): Point => ({ x: eye.x + p.x * zoom, y: eye.y + p.y * zoom });
    const strips = stripsBox(screen, frame.hudScale);
    const inner = shrink(screen, size + 14);
    const seat = away
      ? null
      : this.seat.step(
          land.spots(SEAL_INSET, this.ways),
          (p) => clearOf(frame.signs, onMap(p), size + SEAL_ROOM),
          (p) => {
            const { x, y } = near(p);
            const inside = x > inner.x0 && x < inner.x1 && y > inner.y0 && y < inner.y1;
            return inside && clearOf([strips], { x, y }, size + 4);
          },
          frame.now,
          frame.reduced,
        );
    this.mapSeal.root.visible = false;
    if (seat !== null)
      this.mapSeal.show(near(seat.at), (size + SEAL.grow * pose.beat) * seat.there, pose);

    const rings = land.line(INSET);
    const frameBox = shrink(screen, EDGE.air + 1);
    const clips = rings.map((ring) => clipRing(ring, eye, frameBox));
    const whole = clips.every((clip) => clip.whole);
    const place = whole ? '' : [screen.x0, screen.y0, screen.x1, screen.y1].join();
    const key = `${String(zoom)}|${pose.solid.toFixed(3)}|${String(frame.resolution)}|${String(seat?.at.x)},${String(seat?.at.y)}|${String(away)}|${place}`;
    this.outline.show(key, pose.beat, (g, beat) => {
      const ink: Ink = { solid: pose.solid, beat, resolution: frame.resolution, scale, edge: 0 };
      rings.forEach((ring, i) => {
        const clip = clips[i] as (typeof clips)[number];
        const path = ringPath(land, ring, INSET, eye, frameBox, clip);
        let run: Span = [0, path.length];
        if (seat !== null && i === 0) {
          const mark = nearestOn(ring, seat.at) * zoom;
          const clear = size + SEAL.air;
          run = [mark + clear, mark + path.length - clear];
        }
        drawRays(g, path, [run], ink);
        if (away || clip.frame.length === 0) return;
        // A side of the land is out of view: the outline closes along the edge of the screen.
        const border = path.part(0, path.length);
        const edge = rectPath(frameBox);
        const cut = (what: readonly Span[]): Span[] =>
          what.filter(([a, b]) => holds(border, edge.point((a + b) / 2).at));
        drawRays(g, { ...edge, cut }, clip.frame, ink);
      });
    });
  }

  /** The band on the edge of the screen on the side of the capital. */
  private drawEdge(
    land: CapitalLand,
    frame: CapitalFrame,
    pose: Pose,
    city: Point,
    far: number,
  ): void {
    const { eye, screen } = frame;
    const size = mix(SEAL.map + 2, SEAL.edge, far);
    const boxes = frame.places.map((b) => ({
      x0: b.x0 + eye.x,
      y0: b.y0 + eye.y,
      x1: b.x1 + eye.x,
      y1: b.y1 + eye.y,
    }));
    const place = edgePlace(screen, city, size, boxes, frame.hudScale);
    const path = rectPath(place.frame);
    // What of the land is still on the screen closes along the edge: with the band one stretch, not two.
    let ends: Span = [
      place.u - EDGE.half * mix(0.5, 1, far),
      place.u + EDGE.half * mix(0.5, 1, far),
    ];
    const others: Span[] = [];
    for (const ring of land.line(INSET))
      for (const [c, d] of clipRing(ring, eye, place.frame).frame) {
        const turn = [-path.length, 0, path.length].find((t) => c + t < ends[1] && d + t > ends[0]);
        if (turn === undefined) others.push([c, d]);
        else ends = [Math.min(ends[0], c + turn), Math.max(ends[1], d + turn)];
      }
    this.edgeSeal.show(place.at, size + SEAL.grow * pose.beat, pose);
    this.boxes = bandBoxes(place, path.part(...ends), size);
    const key = [
      frame.screen.x0,
      frame.screen.y0,
      frame.screen.x1,
      frame.screen.y1,
      ...ends,
      ...others.flat(),
      place.u,
      far,
      pose.solid.toFixed(3),
      frame.resolution,
    ].join();
    this.band.show(key, pose.beat, (g, beat) => {
      const ink: Ink = { solid: pose.solid, beat, resolution: frame.resolution, scale: 1, edge: 0 };
      if (others.length > 0) drawRays(g, path, others, ink);
      drawPlate(g, path, ends, far);
      const hole = size + SEAL.air + 1;
      const arms: Span[] = [
        [ends[0], place.u - hole],
        [place.u + hole, ends[1]],
      ];
      drawRays(g, path, arms, { ...ink, edge: far, ends });
    });
  }
}

/** The seal and the band on every side of the screen it lies on: at a corner the room between them stays free. */
function bandBoxes({ at }: EdgePlace, pts: readonly Point[], size: number): Box[] {
  const out: Box[] = [{ x0: at.x - size, y0: at.y - size, x1: at.x + size, y1: at.y + size }];
  const depth = RAYS.edge.depth;
  let run: { box: Box; upright: boolean } | null = null;
  pts.slice(1).forEach((q, i) => {
    const p = pts[i] ?? q;
    const [dx, dy] = [Math.abs(q.x - p.x), Math.abs(q.y - p.y)];
    if (dx + dy < 0.01) return;
    const upright = dy > dx;
    const [sx, sy] = upright ? [depth, 0] : [0, depth];
    const from = run?.upright === upright ? run.box : null;
    const box = {
      x0: Math.min(p.x - sx, q.x - sx, from?.x0 ?? Infinity),
      y0: Math.min(p.y - sy, q.y - sy, from?.y0 ?? Infinity),
      x1: Math.max(p.x + sx, q.x + sx, from?.x1 ?? -Infinity),
      y1: Math.max(p.y + sy, q.y + sy, from?.y1 ?? -Infinity),
    };
    if (from === null) out.push(box);
    else out[out.length - 1] = box;
    run = { box, upright };
  });
  return out;
}
