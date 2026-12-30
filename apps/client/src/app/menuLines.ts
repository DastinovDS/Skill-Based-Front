/**
 * Draws the fights of the picture behind the menu (#1148) as line-ups, with the parts of the match: the
 * stories of `menuFights.ts` stand where `LinePlaces` finds room for them, `lineInk.ts` says what a
 * frame shows and inks the shots, `fallenLayout.ts` lays the fallen out. The picture leaves out what the
 * match tells a player: no number on a helmet, no chevron, no arc of the attack, no sign of a payment.
 *
 * All of it is laid out in the px of the match at its normal zoom and drawn `share` times as big, as the
 * other pieces of the picture are smaller than those of the match.
 */
import type { MapFile } from '../protocol.gen.ts';
import type { Point } from '../render/camera.ts';
import { fallenAlpha, layApart } from '../render/fallenLayout.ts';
import { flashesOf, helmLook, inkFlash, unitLook } from '../render/lineInk.ts';
import type { Block } from '../render/lineGround.ts';
import { landOf, type LandAt } from '../render/lineLand.ts';
import { LinePlaces } from '../render/linePlace.ts';
import { at, type Story, type Unit } from '../render/lineStory.ts';
import { CHIP_HELMET_WIDTH } from '../render/helmetInk.ts';
import { edgeRadius } from '../render/placeLayout.ts';
import { ringRadius } from '../render/cityLayout.ts';
import { EDGE_GAP } from '../render/style.ts';
import { CanvasPen } from './canvasPen.ts';
import { putHelmet } from './helmetStamps.ts';
import { CONTACT, tellFight, type Fight } from './menuFights.ts';
import { pieceScale, menuCityRadius, type Scene } from './menuScene.ts';

/** The helmet the survivors walk in under, for the caller to draw as its other groups. */
export interface Crown extends Point {
  readonly side: 0 | 1;
  /** The share of its units with a charge. */
  readonly charge: number;
  readonly face: number;
  readonly swell: number;
  readonly alpha: number;
}

export interface LinesLook {
  /** The colour of each side. */
  readonly colours: readonly [number, number];
  /** The pixels of the screen a CSS px has: a line is never thinner than one. */
  readonly ratio: number;
  /** How much of a side's piece shows at a point of the window (the fog). */
  readonly seen: (side: 0 | 1, p: Point) => number;
}

/** The box of the name under a city, px of the window: its capitals are about this wide (`menuPaint.ts`). */
const NAME = { letter: 8.4, top: 2, bottom: 14, weight: 2.4 } as const;
const CITY_WEIGHT = 2;

export class MenuLines {
  private readonly map: MapFile;
  private readonly places: LinePlaces;
  private readonly stories = new Map<Fight, Story>();
  private readonly fights = new Map<object, Fight>();
  private readonly mouths = new Map<Unit, Point>();

  /** `cells`: the areas of the map by node, world units; without them the ground is not looked at. */
  constructor(
    private readonly scene: Scene,
    private readonly share: number,
    cells: readonly (readonly Point[])[] | null,
  ) {
    const px = (v: number): number => v / share;
    const nodes = [...scene.nodes].sort((a, b) => a.id - b.id);
    this.map = {
      nodes: nodes.map((n) => ({
        id: n.id,
        x: px(n.x),
        y: px(n.y),
        kind: n.kind,
        name: n.name,
        capital_of: null,
        vp: 0,
      })),
      edges: scene.edges.map((e) => ({ a: e.a.id, b: e.b.id })),
    } as unknown as MapFile;
    const k = pieceScale(scene) * scene.scale;
    // The radius whose edge at the normal zoom is the edge the picture draws round the node.
    const radii = nodes.map((n) => px(ringRadius(menuCityRadius(n.kind)) * k) - EDGE_GAP);
    const blocks: readonly (readonly [number, Block])[] = nodes.flatMap((n, i) => {
      const [x, y] = [px(n.x), px(n.y)];
      const ring = edgeRadius(radii[i] ?? 0, 1);
      const half = ring * 0.9;
      const city: Block = {
        x0: x - half,
        y0: y - half,
        x1: x + half,
        y1: y + half,
        w: CITY_WEIGHT,
      };
      const wide = px((n.name.length * NAME.letter) / 2);
      const name: Block = {
        x0: x - wide,
        y0: y + ring + px(NAME.top),
        x1: x + wide,
        y1: y + ring + px(NAME.bottom),
        w: NAME.weight,
      };
      return n.city
        ? ([
            [-1, name],
            [n.id, city],
          ] as const)
        : ([[n.id, city]] as const);
    });
    this.places = new LinePlaces({
      map: this.map,
      me: 0,
      radiusOf: (node) => radii[node] ?? 0,
      blocks: (_zoom, node) => blocks.flatMap(([id, b]) => (id === node ? [] : [b])),
      signs: () => ({ figure: { x0: 0, y0: 0, x1: 0, y1: 0 }, all: [] }),
      land: this.land(cells),
      figureBox: () => null,
      numberShare: () => 0,
    });
  }

  private land(cells: readonly (readonly Point[])[] | null): LandAt {
    const { scene, share } = this;
    // Every point is on the land of the fight.
    if (cells === null) return () => 0;
    const width = Math.max(0, ...cells.flatMap((c) => c.map((p) => p.x)));
    const height = Math.max(0, ...cells.flatMap((c) => c.map((p) => p.y)));
    const land = landOf(cells, width, height);
    return (x, y) =>
      land((x * share - scene.origin.x) / scene.scale, (y * share - scene.origin.y) / scene.scale);
  }

  /** The number of the road between two nodes; -1: there is none. */
  road(a: number, b: number): number {
    return this.map.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  }

  /** The fight that stands for `key` (a capture of the loop, a scene), made once. */
  fightOf(key: object, make: () => Fight): Fight {
    let fight = this.fights.get(key);
    if (fight === undefined) this.fights.set(key, (fight = make()));
    return fight;
  }

  /** The story of `fight`, told and put on its ground once. */
  private story(fight: Fight): Story {
    let story = this.stories.get(fight);
    if (story === undefined) {
      story = tellFight(this.map, fight);
      this.stories.set(fight, story);
      this.places.begin(1, [...this.stories.values()]);
    }
    return story;
  }

  /** Does the work of a fight ahead of its first frame. */
  prepare(fight: Fight): void {
    this.places.field(this.story(fight));
  }

  /** Where the group of `side` has come to when the fight begins, px of the window. */
  mouth(fight: Fight, side: 0 | 1): Point {
    const s = this.story(fight);
    const unit = s.units.find((u) => u.side === side);
    if (unit === undefined) return { x: 0, y: 0 };
    let mouth = this.mouths.get(unit);
    if (mouth === undefined)
      this.mouths.set(unit, (mouth = this.screen(s, this.places.poseOf(s, unit, CONTACT))));
    return mouth;
  }

  private screen(s: Story, p: Point): Point {
    const o = this.places.origin(s);
    return { x: (o.x + p.x) * this.share, y: (o.y + p.y) * this.share };
  }

  /** The fallen of `fight`, under everything else; `ticks` from its contact. */
  fallen(c: CanvasRenderingContext2D, fight: Fight, ticks: number, look: LinesLook): void {
    const s = this.story(fight);
    const alpha = fallenAlpha(s, CONTACT + ticks, false);
    if (alpha <= 0) return;
    const poses = layApart(s.fallen.map(({ unit, t }) => this.places.lostPose(s, unit, t)));
    s.fallen.forEach(({ unit: { side } }, i) => {
      const pose = poses[i];
      if (pose === undefined) return;
      const p = this.screen(s, pose);
      const face = Math.sign(pose.face) || 1;
      const width = CHIP_HELMET_WIDTH * pose.s * this.share;
      putHelmet(
        c,
        'fallen',
        side,
        look.colours,
        { ...p, width, face },
        alpha * look.seen(side, p),
        look.ratio,
      );
    });
  }

  /** The line-up of `fight` and its shots, `ticks` from its contact; `still`: no shots. */
  draw(
    c: CanvasRenderingContext2D,
    fight: Fight,
    ticks: number,
    look: LinesLook,
    still = false,
  ): Crown[] {
    const s = this.story(fight);
    const { places, share } = this;
    const t = CONTACT + ticks;
    // Who stands lower in the window stands in front.
    const units = s.units
      .flatMap((u) => {
        const seen = unitLook(places, s, u, t);
        return seen === null ? [] : [{ side: u.side, seen }];
      })
      .sort((a, b) => a.seen.pose.y - b.seen.pose.y);
    for (const { side, seen } of units) {
      const { pose, on } = seen;
      const p = this.screen(s, { x: pose.x, y: pose.y + seen.sunk });
      const at = { ...p, width: CHIP_HELMET_WIDTH * pose.s * share, face: pose.face };
      const alpha = seen.alpha * look.seen(side, p);
      if (on < 1) putHelmet(c, 'empty', side, look.colours, at, alpha, look.ratio);
      if (on > 0) putHelmet(c, 'charged', side, look.colours, at, alpha * on, look.ratio);
    }
    const crowns = s.helms.flatMap((h): Crown[] => {
      const seen = helmLook(places, s, h, t);
      const n = at(h.counts, t) ?? h.counts[0];
      if (seen === null || n === undefined) return [];
      const p = this.screen(s, seen.pose);
      const { swell, alpha } = seen;
      const charge = n.charged / Math.max(1, n.units);
      return [{ ...p, side: h.side, charge, face: seen.pose.face, swell, alpha }];
    });
    if (still) return crowns;
    const o = places.origin(s);
    const { k } = places.field(s);
    for (const fx of s.fx) {
      if (fx.kind !== 'meet' && fx.kind !== 'hit') continue;
      const flashes = flashesOf(places, s, fx, t);
      if (flashes.length === 0) continue;
      const middle = { x: o.x * share, y: o.y * share };
      c.save();
      c.globalAlpha *= Math.min(look.seen(0, middle), look.seen(1, middle));
      c.scale(share, share);
      const pen = new CanvasPen(c);
      for (const f of flashes)
        inkFlash(pen, f, o, k, look.colours, (w) => Math.max(w, 1 / (look.ratio * share)));
      c.restore();
    }
    return crowns;
  }
}
