/** The variants of the sign of a bounce (part 1 of the page), drawn over the client's scene. */
import { Container, Graphics } from 'pixi.js';
import type { RenderFrame } from '@client/net/interpolate.ts';
import { reducedMotion } from '@client/render/motion.ts';
import type { MapFile } from '@client/protocol.gen.ts';
import type { LinePlaces } from '@client/render/linePlace.ts';
import type { Helm, Story } from '@client/render/lineStory.ts';
import type { LineTeller } from '@client/render/lineTeller.ts';
import type { MapScene } from '@client/render/mapScene.ts';
import { CASING, INK, ownerColor, playerColours, type ColourIds, type PlayerColours } from '@client/render/style.ts';
import { easeSettle, easeTravel } from '@client/theme/tokens.ts';
import type { Extra } from './stage.ts';
import { Turns, type Turn } from './turns.ts';

export type BounceId = 'today' | 'A' | 'B' | 'C';
export const chosen: { v: BounceId } = { v: 'today' };

/** Ticks (10 a second). */
export const TIME = {
  /** After the helmets have turned: the spear, and the signs of the place, once the defenders are off it. */
  delay: 1,
  place: 3,
  /** The signs of the place go with the fallen: so long after the last shot. */
  until: 50,
  out: 3,
} as const;

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Spot extends Point {
  readonly width: number;
  /** A figure at the edge of the fog fades, and its spear with it. */
  readonly alpha: number;
}
/** The members of the client's scene the signs read (private there). */
interface Inside {
  readonly me: 0 | 1;
  readonly map: MapFile;
  readonly source: { events(): Parameters<Turns['update']>[2] };
  readonly teller: LineTeller;
  readonly lines: {
    readonly places: LinePlaces;
    readonly layer: Container;
    readonly tokens: ReadonlyMap<Helm | string, { readonly view: Container; readonly token: { readonly width: number } }>;
    signAt(s: Story): (Point & { readonly size: number }) | null;
  };
  readonly entities: {
    groupPoints(): ReadonlyMap<string, { x: number; y: number; width: number; scale: number }>;
    readonly figures: { spots(): { id: string; at: Point; token: { width: number }; view: Container }[] };
  };
}

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const part = (t: number, from: number, ticks: number): number => clamp((t - from) / ticks);

export class BounceSigns implements Extra {
  /** At the edge of the city, under the helmets of the line-ups. */
  private readonly edge = new Graphics({ label: 'bounce-edge' });
  /** On the ground: over the veil and the fallen, under everything that lives. */
  private readonly ground = new Graphics({ label: 'bounce-ground' });
  /** With the group. */
  private readonly top = new Graphics({ label: 'bounce-top' });
  private readonly turns: Turns;
  private readonly in: Inside;
  private readonly colours: PlayerColours;
  /** What the last frame drew, for the checks. */
  shown: { key: string; x: number; y: number }[] = [];

  constructor(scene: MapScene, ids: ColourIds) {
    this.in = scene as unknown as Inside;
    this.turns = new Turns(this.in.map);
    this.colours = playerColours(this.in.me, ids);
    const { layer } = scene.layers;
    this.in.lines.layer.addChildAt(this.edge, 1);
    layer.fog.addChild(this.ground);
    layer.effects.addChild(this.top);
  }

  destroy(): void {
    for (const g of [this.edge, this.ground, this.top]) if (!g.destroyed) g.destroy();
  }

  frame(_scene: MapScene, frame: RenderFrame): void {
    const { teller, lines, source } = this.in;
    const t = teller.now;
    this.turns.update(teller.stories, frame, source.events(), t);
    for (const g of [this.edge, this.ground, this.top]) g.clear();
    this.shown = [];
    if (chosen.v === 'today') return;
    const z = lines.places.zoom;
    this.ground.scale.set(1 / z);
    this.top.scale.set(1 / z);
    const done = new Set<string>();
    const carried: { turn: Turn; spot: Spot; alpha: number }[] = [];
    for (const turn of this.turns.list()) {
      if (t < turn.t + (chosen.v === 'B' ? TIME.delay : TIME.place)) continue;
      if (chosen.v !== 'B') {
        const place = `${turn.story.key}/${String(turn.edge)}/${String(turn.side)}`;
        if (done.has(place)) continue;
        done.add(place);
        const alpha = this.stay(turn, t);
        if (alpha > 0) (chosen.v === 'A' ? this.shut : this.glance).call(this, turn, t, alpha);
      } else {
        const alpha = 1 - part(t, turn.gone, reducedMotion() ? 0.01 : TIME.out);
        const spot = alpha > 0 ? this.spotOf(turn) : null;
        if (spot === null) continue;
        carried.push({ turn, spot, alpha: alpha * spot.alpha });
      }
    }
    // Groups that walk over one another show one spear, on the first of them.
    const far = ({ turn, spot }: (typeof carried)[number]): number => {
      const o = lines.places.origin(turn.story);
      return Math.hypot(spot.x - o.x, spot.y - o.y);
    };
    const drawn: Spot[] = [];
    for (const { turn, spot, alpha } of carried.sort((a, b) => far(b) - far(a))) {
      if (drawn.some((d) => Math.hypot(d.x - spot.x, d.y - spot.y) < spot.width)) continue;
      drawn.push(spot);
      this.spear(turn, t, alpha, spot);
    }
  }

  /** The signs of a place: as long as the fallen, gone at once with a new fight there. */
  private stay(turn: Turn, t: number): number {
    const { lastShot, cleared } = turn.story;
    if (lastShot === null || t >= cleared) return 0;
    const age = t - lastShot;
    if (reducedMotion()) return age < TIME.until ? 1 : 0;
    return 1 - part(age, TIME.until, TIME.out);
  }

  /** Signs keep about their size on the screen. */
  private get k(): number {
    return clamp(this.in.lines.places.zoom, 0.8, 1.55);
  }

  /** Where the helmet of the group is drawn now, px of the map. */
  private spotOf(turn: Turn): Spot | null {
    const { lines, entities, teller } = this.in;
    const z = lines.places.zoom;
    const crown = lines.tokens.get(turn.helm);
    if (crown !== undefined && teller.now < turn.helm.gone)
      return { x: crown.view.x, y: crown.view.y, width: crown.token.width * crown.view.scale.x, alpha: 1 };
    const id = turn.helm.mover?.id;
    if (id === undefined) return null;
    const own = entities.groupPoints().get(id);
    if (own !== undefined && turn.gone === Infinity)
      return { x: own.x * z, y: own.y * z, width: own.width * own.scale * z, alpha: 1 };
    const foe = entities.figures.spots().find((s) => s.id === id && s.view.visible);
    if (foe === undefined) return null;
    return { x: foe.at.x * z, y: foe.at.y * z, width: foe.token.width * foe.view.scale.x * z, alpha: foe.view.alpha };
  }

  /**
   * The way out of the city by the road of `turn`, turned as little as it takes to keep `spots` (out from the edge
   * and across, px) clear of the fallen and of the laurel, the star and the terrain sign on the edge.
   */
  private clear(turn: Turn, spots: readonly (readonly [number, number])[]): number {
    const { lines } = this.in;
    const { places } = lines;
    const s = turn.story;
    const k = this.k;
    const angle = places.roadAngle(s, turn.edge) + (turn.back ? Math.PI : 0);
    const r = places.ringOf(s);
    const sign = lines.signAt(s);
    const blocks = [
      ...s.fallen.map(({ unit, t }) => ({ ...places.lostPose(s, unit, t), size: 11 * k })),
      ...(sign === null ? [] : [{ x: sign.x, y: sign.y, size: sign.size }]),
      { x: -r * 0.74, y: -r * 0.74, size: 8 * k },
    ];
    const cost = (turned: number): number => {
      const [c, n] = [Math.cos(angle + turned), Math.sin(angle + turned)];
      let sum = Math.abs(turned) * 30;
      for (const [f, w] of spots) {
        const x = c * (r + f * k) - n * w * k;
        const y = n * (r + f * k) + c * w * k;
        for (const b of blocks) sum += Math.max(0, b.size + 3 * k - Math.hypot(b.x - x, b.y - y));
      }
      return sum;
    };
    let best = 0;
    for (let i = 1; i <= 36; i++) {
      const turned = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 0.05;
      if (cost(turned) < cost(best) - 1e-6) best = turned;
    }
    return angle + best;
  }

  // --- A: the gate is shut -------------------------------------------------------------------------------

  /**
   * Over the arc of the attack at the edge of the city the defenders' own arc closes, two leaves to the middle, and
   * the spear of the attack lies broken before it.
   */
  private shut(turn: Turn, t: number, alpha: number): void {
    const { lines } = this.in;
    const { places } = lines;
    const s = turn.story;
    const k = this.k;
    const still = reducedMotion();
    const q = still ? 1 : easeSettle(part(t, turn.t + TIME.place, 2.4));
    const broke = still ? 1 : easeSettle(part(t, turn.t + TIME.place + 2, 3));
    const g = this.edge;
    const foe = ownerColor(this.colours, turn.side);
    if (turn.node === null) return;
    const o = places.origin(s);
    const r = places.ringOf(s) + 5.5 * k;
    const half = 0.62;
    // The arrow with its shaft beside it, and the ends of the arc.
    const mid = this.clear(turn, [[18, 0], [18, -9], [18, 9], [20, -15], [20, 13], [4, -14], [4, 14]]);
    const at = (a: number, d: number): Point => ({ x: o.x + Math.cos(a) * d, y: o.y + Math.sin(a) * d });
    const wall = turn.holder === null ? INK : ownerColor(this.colours, turn.holder);
    for (const side of [-1, 1]) {
      const from = mid + side * half;
      const to = mid + side * half * (1 - q);
      const [a0, a1] = side < 0 ? [from, to] : [to, from];
      const leaf = (w: number, d: number, color: number, a = alpha): void => {
        const p = at(a0, r + d);
        g.moveTo(p.x, p.y).arc(o.x, o.y, r + d, a0, a1).stroke({ width: w, color, alpha: a, cap: 'butt' });
      };
      leaf(8.4 * k, 0, CASING);
      leaf(4.6 * k, 0, wall);
      leaf(1.1 * k, 2.4 * k, INK);
      // The hinge.
      const [p, h] = [at(from, r - 4.2 * k), at(from, r + 4.2 * k)];
      g.moveTo(p.x, p.y).lineTo(h.x, h.y).stroke({ width: 4.4 * k, color: CASING, alpha });
      g.moveTo(p.x, p.y).lineTo(h.x, h.y).stroke({ width: 1.8 * k, color: INK, alpha });
    }
    // The spear of the attack in two halves on the ground before the wall, across the way in: no arrow, it points nowhere.
    const [c, n] = [Math.cos(mid), Math.sin(mid)];
    const base = r + 13 * k;
    const lay = (f: number, w: number, lean: number, far: number) => (x: number, y: number): Point => {
      const [cl, sl] = [Math.cos(lean), Math.sin(lean)];
      const [ff, ww] = [f + far * broke + x * sl + y * cl, w + x * cl - y * sl];
      return { x: o.x + c * (base + ff * k) - n * ww * k, y: o.y + n * (base + ff * k) + c * ww * k };
    };
    const butt = lay(0, 1.5, -0.32 * broke, 0);
    const front = lay(0, -1.5, Math.PI + 0.5 * broke, 1);
    const shape = (on: (x: number, y: number) => Point, pts: readonly (readonly [number, number])[]): number[] =>
      pts.map(([x, y]) => on(x, y)).flatMap((p) => [p.x, p.y]);
    const wood = [
      shape(butt, [[0, -1.3], [12.5, -1.3], [12.5, 1.3], [1.8, 1.3]]),
      shape(front, [[0, 1.3], [7, 1.3], [7, -1.3], [1.8, -1.3]]),
    ];
    const blade = shape(front, [[6, 0], [9, 3.4], [16, 0], [9, -3.4]]);
    for (const pts of [...wood, blade]) g.poly(pts).stroke({ width: 3.6 * k, color: CASING, alpha, join: 'round' });
    for (const pts of wood) g.poly(pts).fill({ color: INK, alpha });
    g.poly(blade).fill({ color: foe, alpha }).stroke({ width: 0.9 * k, color: INK, alpha, join: 'miter' });
    this.shown.push({ key: turn.key, ...at(mid, r) });
  }

  // --- B: the broken spear ---------------------------------------------------------------------------------

  /** The group carries its spear home, broken: over its shoulder, away from the way it goes. */
  private spear(turn: Turn, t: number, alpha: number, spot: Spot): void {
    const still = reducedMotion();
    const k = this.k;
    const q = still ? 1 : easeSettle(part(t, turn.t + TIME.delay, 3.2));
    const snap = still ? 1 : easeSettle(part(t, turn.t + TIME.delay + 2.4, 3));
    const face = turn.side === this.in.me ? 1 : -1;
    const g = this.top;
    // From the shoulder behind the helmet up and back.
    const root = { x: spot.x - face * spot.width * 0.3, y: spot.y - spot.width * 0.06 };
    const a = (-Math.PI / 2 - 0.42 * face) as number;
    const len = 20 * k * q;
    const dir = { x: Math.cos(a), y: Math.sin(a) };
    const brk = { x: root.x + dir.x * len, y: root.y + dir.y * len };
    const bend = a - face * 1.85 * snap;
    const bd = { x: Math.cos(bend), y: Math.sin(bend) };
    const shaft = 8 * k;
    const neck = { x: brk.x + bd.x * shaft, y: brk.y + bd.y * shaft };
    const head = (f: number, w: number): number[] => [neck.x + bd.x * f * k - bd.y * w * k, neck.y + bd.y * f * k + bd.x * w * k];
    const color = ownerColor(this.colours, turn.side);
    const line = (w: number, tint: number): void => {
      g.moveTo(root.x, root.y).lineTo(brk.x, brk.y).stroke({ width: w, color: tint, alpha, cap: 'butt' });
      g.moveTo(brk.x + bd.x * 2.6 * k, brk.y + bd.y * 2.6 * k)
        .lineTo(neck.x, neck.y)
        .stroke({ width: w, color: tint, alpha, cap: 'butt' });
    };
    const blade = [head(-0.5, -1.2), head(3.4, -4.4), head(14, 0), head(3.4, 4.4), head(-0.5, 1.2)].flat();
    line(5.6 * k, CASING);
    g.poly(blade).stroke({ width: 3.6 * k, color: CASING, alpha, join: 'round' });
    line(2.4 * k, INK);
    g.poly(blade).fill({ color, alpha }).stroke({ width: 1, color: INK, alpha, join: 'miter' });
    this.shown.push({ key: turn.key, x: brk.x, y: brk.y });
  }

  // --- C: glanced off ----------------------------------------------------------------------------------------

  /** The track of the attack on the ground: up to the edge of the city, off it at an angle, and away. */
  private glance(turn: Turn, t: number, alpha: number): void {
    const { places } = this.in.lines;
    const s = turn.story;
    const k = this.k;
    const o = places.origin(s);
    const angle = this.clear(turn, [[4, 0], [14, -7], [14, 7], [27, -13], [27, 13], [34, 16]]);
    const r = places.ringOf(s) + 3.4 * k;
    const [c, n] = [Math.cos(angle), Math.sin(angle)];
    const at = (f: number, w: number): Point => ({ x: o.x + c * (r + f * k) - n * w * k, y: o.y + n * (r + f * k) + c * w * k });
    const q = reducedMotion() ? 1 : easeTravel(part(t, turn.t + TIME.place, 5));
    const [a, b, e] = [at(27, -13), at(1, 0), at(27, 13)];
    const color = ownerColor(this.colours, turn.side);
    const g = this.ground;
    const mix = (p: Point, u: Point, f: number): Point => ({ x: p.x + (u.x - p.x) * f, y: p.y + (u.y - p.y) * f });
    const inn = mix(a, b, clamp(q * 2));
    const out = q > 0.5 ? mix(b, e, clamp(q * 2 - 1)) : null;
    const path = (w: number, tint: number): void => {
      g.moveTo(a.x, a.y).lineTo(inn.x, inn.y);
      if (out !== null) g.lineTo(out.x, out.y);
      g.stroke({ width: w * k, color: tint, alpha, cap: 'butt', join: 'miter' });
    };
    path(5.6, CASING);
    path(2.6, color);
    if (out !== null) {
      const d = Math.hypot(e.x - b.x, e.y - b.y);
      const [ux, uy] = [(e.x - b.x) / d, (e.y - b.y) / d];
      const h = (f: number, w: number): number[] => [out.x + ux * f * k - uy * w * k, out.y + uy * f * k + ux * w * k];
      g.poly([h(9, 0), h(-2.5, -5.8), h(0, 0), h(-2.5, 5.8)].flat())
        .stroke({ width: 3 * k, color: CASING, alpha, join: 'round' })
        .fill({ color, alpha });
      // Where it struck: three cuts in ink.
      for (const w of [-7, 0, 7]) {
        const [p, u] = [at(-1.4 - Math.abs(w) * 0.05, w * 0.55), at(-6.4, w)];
        g.moveTo(p.x, p.y).lineTo(u.x, u.y).stroke({ width: 3.6 * k, color: CASING, alpha });
        g.moveTo(p.x, p.y).lineTo(u.x, u.y).stroke({ width: 1.5 * k, color: INK, alpha });
      }
    }
    this.shown.push({ key: turn.key, ...b });
  }
}

export const bounceSigns = (scene: MapScene, colours: ColourIds): Extra => new BounceSigns(scene, colours);
