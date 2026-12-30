/**
 * Draws the fights as line-ups (#1077, ui-style 84 and 85): one small helmet per unit, facing the enemy
 * in the open, one thing at a time. A side without a charge left loses a unit; at the end the survivors
 * gather under one helmet with their number and walk where they are. From far out one helmet with its
 * number stands for a side.
 *
 * What happens is told by `lineStory.ts`, where it is by `linePlace.ts`; this only draws. Helmets,
 * chevrons and the heads of bonus shots are baked sprites from pools, the big helmets are the tokens of
 * the map; two `Graphics` carry the lines, and are touched only while there is something in them.
 */
import { Container, Graphics } from 'pixi.js';
import { easeSettle, easeTravel } from '../theme/tokens.ts';
import type { MapFile, PlayerId } from '../protocol.gen.ts';
import type { BakedSprite, BakeSpec, SpriteCache } from './bake.ts';
import { OCTA_LOOK, chevronBadgeSpec, helmetChipSpec, octagramSpec } from './bakedShapes.ts';
import type { BadgeDir } from './badgeLayout.ts';
import { symbolScale, type Point } from './camera.ts';
import { fitReach } from './cityLayout.ts';
import { helmetFit, helmetWidth } from './helmetFit.ts';
import type { TokenSpot } from './layout.ts';
import { PLAYERS, foeOf } from './lineFacts.ts';
import { footprint } from './lineGround.ts';
import { LinePlaces, type Held, type LineWorld, type Pose } from './linePlace.ts';
import {
  archPoint,
  easeInOut,
  easeOut,
  easeOutQuad,
  etchPoints,
  headDirection,
  octaAngles,
} from './lineShot.ts';
import {
  BEAT,
  at,
  standing,
  stillClock,
  type Fx,
  type Helm,
  type Story,
  type Unit,
} from './lineStory.ts';
import { laurelAt, starAt } from './placeLayout.ts';
import { Token, type EntityKit } from './shapes.ts';
import {
  CASING,
  DARK_PLATE,
  FINE_RING,
  INK,
  RIBBON_ENGRAVED,
  WARN,
  ownerColor,
  type PlayerColours,
} from './style.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

/** The size of a chevron at scale 1, CSS px, and how high it stands over the middle of its helmet. */
const CHEVRON = { size: 10, over: 12.5, more: 2, apart: 7 } as const;
/** The part of a tick in which a helmet goes out once its charge has left. */
const OUT_TICKS = 1;
/** How long the marks of a shot live after it has landed, ticks. */
const SPARK = 6;
/** The ring of a city that has held, ticks. */
const HELD = 12;
/** The siege arcs come in and go, ticks. */
const SIEGE = { in: 3, stay: 9, out: 4 } as const;

/** A unit of a line-up a click can pick: its group, world units. */
export interface Fighter {
  readonly id: string;
  readonly node: number | null;
  readonly x: number;
  readonly y: number;
  readonly half: number;
}

interface Pool {
  readonly list: BakedSprite[];
  readonly parent: Container;
  used: number;
}

export class LineView {
  readonly places: LinePlaces;
  private readonly layer = new Container({ label: 'line-ups', eventMode: 'none' });
  private readonly under = new Graphics({ label: 'line-ground' });
  private readonly crowd = new Container({ label: 'line-crowd' });
  private readonly lines = new Graphics({ label: 'line-shots' });
  private readonly helmets: Pool;
  private readonly marks: Pool;
  /** The helmets with a number: one of each gathering, one a side from far out. */
  private readonly tokens = new Map<Helm | string, Crown>();
  private readonly specs = new Map<string, BakeSpec>();
  /** The way out of the charges the plains take (`wayOut`). */
  private readonly outs = new Map<Unit, number>();
  private underKey = '';
  private drewLines = false;
  private resolution = 1;
  private labelResolution = 1;
  private spots: ReadonlyMap<string, TokenSpot> = new Map();
  private picks: readonly Fighter[] = [];
  private readonly map: MapFile;
  private readonly me: PlayerId;

  constructor(
    parent: Container,
    private readonly world: LineWorld,
    private readonly cache: SpriteCache,
    /** The shapes of the tokens of the map (`EntityView.kit`): the big helmets are the same pieces. */
    private readonly kit: EntityKit,
    private readonly colours: PlayerColours,
  ) {
    this.map = world.map;
    this.me = world.me;
    this.places = new LinePlaces(world);
    const helmets = new Container({ label: 'line-helmets' });
    const marks = new Container({ label: 'line-marks' });
    this.helmets = { list: [], parent: helmets, used: 0 };
    this.marks = { list: [], parent: marks, used: 0 };
    this.layer.addChild(this.under, helmets, this.crowd, this.lines, marks);
    parent.addChild(this.layer);
  }

  destroy(): void {
    this.layer.destroy({ children: true });
    this.tokens.clear();
  }

  /** The device pixel ratio: a line is never thinner than one device pixel. */
  setScreenResolution(resolution: number): void {
    if (resolution > 0) this.resolution = resolution;
  }

  /** The resolution of the numbers in the big helmets. */
  setLabelResolution(resolution: number): void {
    this.labelResolution = resolution;
    for (const { token } of this.tokens.values())
      for (const text of token.labels())
        if (text.resolution !== resolution) text.resolution = resolution;
  }

  /** Where the own groups in line-ups stand, as one box each: their selection, the lines of their orders. */
  groupSpots(): ReadonlyMap<string, TokenSpot> {
    return this.spots;
  }

  /** The own units in line-ups, for the pointer. */
  fighters(): readonly Fighter[] {
    return this.picks;
  }

  /** The boxes of the line-ups drawn now, world units: what stands beside the map keeps clear of them. */
  boxes(stories: readonly Story[], t: number): { x: number; y: number; w: number; h: number }[] {
    return stories
      .filter((s) => t < s.calm)
      .map((s) => {
        const o = this.places.origin(s);
        const e = s.epochs.at(-1);
        const feet = this.places.far
          ? PLAYERS.map((side) => ({ ...this.places.farPose(s, side), half: 16 }))
          : footprint(this.places.field(s), [
              e?.places[foeOf(s.outer)] ?? [],
              e?.places[s.outer] ?? [],
            ]);
        const xs = feet.flatMap((f) => [f.x - f.half - 2, f.x + f.half + 2]);
        const ys = feet.flatMap((f) => [f.y - f.half - 14, f.y + f.half + 4]);
        const z = this.places.zoom;
        const [x, y] = [Math.min(...xs), Math.min(...ys)];
        return {
          x: (o.x + x) / z,
          y: (o.y + y) / z,
          w: (Math.max(...xs) - x) / z,
          h: (Math.max(...ys) - y) / z,
        };
      });
  }

  /**
   * First in a frame: the camera, and where the line-ups hold back who comes up a road to them, world
   * units by id (`LinePlaces.held`). `lying`: the stories whose places are still asked for (`FallenView`).
   */
  hold(
    stories: readonly Story[],
    t: number,
    zoom: number,
    reduced: boolean,
    lying: readonly Story[] = [],
  ): ReadonlyMap<string, Held> {
    this.places.still = reduced;
    this.places.begin(zoom, stories, lying);
    return this.places.held(t);
  }

  /** Then the picture, for the same camera: `t` is the clock of the stories. */
  update(stories: readonly Story[], t: number, tickHz: number, reduced: boolean): void {
    const { zoom } = this.places;
    this.helmets.used = 0;
    this.marks.used = 0;
    if (this.drewLines) this.lines.clear();
    this.drewLines = false;
    for (const crown of this.tokens.values()) crown.used = false;
    if (stories.length > 0) this.layer.scale.set(1 / zoom);
    const spots = new Map<string, TokenSpot>();
    const picks: Fighter[] = [];
    this.drawGround(stories, t, reduced);
    for (const s of stories)
      this.draw(s, reduced ? stillClock(s, t) : t, reduced, tickHz, spots, picks);
    this.spots = spots;
    this.picks = picks;
    for (const pool of [this.helmets, this.marks])
      for (let i = pool.used; i < pool.list.length; i++) {
        const sprite = pool.list[i];
        if (sprite !== undefined) sprite.visible = false;
      }
    for (const [key, crown] of this.tokens) {
      if (crown.used) continue;
      crown.view.destroy({ children: true });
      this.tokens.delete(key);
    }
    for (const unit of this.outs.keys())
      if (!stories.some((s) => s.units.includes(unit))) this.outs.delete(unit);
    this.sortHelmets();
  }

  /** Who stands lower on the screen stands in front. */
  private sortHelmets(): void {
    const { children } = this.helmets.parent;
    for (let i = 1; i < children.length; i++) {
      if ((children[i - 1]?.y ?? 0) <= (children[i]?.y ?? 0)) continue;
      children.sort((a, b) => a.y - b.y);
      return;
    }
  }

  // --- A story ----------------------------------------------------------------------------------------

  private draw(
    s: Story,
    t: number,
    reduced: boolean,
    tickHz: number,
    spots: Map<string, TokenSpot>,
    picks: Fighter[],
  ): void {
    const o = this.places.origin(s);
    if (this.places.far) this.sides(s, t, o, spots, picks);
    else this.units(s, t, o, spots, picks);
    for (const h of s.helms) this.big(s, h, t, o, spots, picks);
    for (const fx of s.fx) if (!reduced || fx.kind === 'owe') this.effect(s, fx, t, o, tickHz);
  }

  private units(
    s: Story,
    t: number,
    o: Point,
    spots: Map<string, TokenSpot>,
    picks: Fighter[],
  ): void {
    const teams = new Map<string, Pose[]>();
    for (const u of s.units) {
      if (t < u.born) continue;
      const falls = u.fell === null ? -1 : (t - u.fell) / BEAT.fall;
      if (falls >= 1 || (u.helm !== null && t >= u.helm.t1)) continue;
      const pose = this.places.poseOf(s, u, t);
      // The charge is gone in a tenth of a second: the helmet goes out while the shot is still at it.
      const change = at(u.charge, t);
      const on =
        change === undefined || change.on
          ? Number(change?.on ?? true)
          : change.by === 'view' && change.t === u.born
            ? 0
            : 1 - clamp((t - change.t) / OUT_TICKS);
      if (falls >= 0) {
        this.fall(u, on, pose, falls, o);
        continue;
      }
      if (u.helm !== null && t >= u.helm.t0) {
        this.closing(s, u, u.helm, on, pose, t, o);
        continue;
      }
      this.helmet(u.side, on, pose, o);
      const shown = clamp((t - u.born - 3) / 3);
      this.chevron('up', at(u.up, t)?.n ?? 0, pose, o, shown);
      this.chevron('down', at(u.down, t)?.n ?? 0, pose, o, shown);
      if (u.side !== this.me || !s.taken.has(u.team)) continue;
      const team = teams.get(u.team);
      if (team === undefined) teams.set(u.team, [pose]);
      else team.push(pose);
      const z = this.places.zoom;
      picks.push({
        id: u.team,
        node: s.node,
        x: (o.x + pose.x) / z,
        y: (o.y + pose.y) / z,
        half: (11 * pose.s) / z,
      });
    }
    for (const [id, poses] of teams) spots.set(id, this.spotOf(poses, o));
  }

  /** The box of a group in a line-up, as a helmet wide enough to cover all of it. */
  private spotOf(poses: readonly Pose[], o: Point): TokenSpot {
    const z = this.places.zoom;
    const xs = poses.map((p) => p.x);
    const ys = poses.map((p) => p.y);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const k = poses[0]?.s ?? 1;
    const size = Math.max(x1 - x0 + 24 * k, (y1 - y0 + 21 * k) * 1.1) / z;
    // In steps: the outlines of helmets are kept by their width.
    const width = Math.ceil(size / 4) * 4;
    return {
      x: (o.x + (x0 + x1) / 2) / z,
      y: (o.y + (y0 + y1) / 2) / z,
      side: width / 1.34,
      width,
      scale: 1,
    };
  }

  /** From far out: one helmet with its number for everybody of a side who still stands. */
  private sides(
    s: Story,
    t: number,
    o: Point,
    spots: Map<string, TokenSpot>,
    picks: Fighter[],
  ): void {
    for (const side of PLAYERS) {
      // Who has just joined is on its way to the helmet of its side and counts there when it has come.
      const ways = new Map<string, { readonly pose: Pose; readonly units: Unit[] }>();
      const units = standing(s, side, t).filter((u) => {
        const pose = this.places.joinPose(s, u, t);
        if (pose === null) return true;
        const key = `${s.key}:${u.team}:${String(u.born)}`;
        const way = ways.get(key);
        if (way === undefined) ways.set(key, { pose, units: [u] });
        else way.units.push(u);
        return false;
      });
      for (const [key, way] of ways) {
        const crown = this.crown(key);
        const charged = way.units.filter((u) => at(u.charge, t)?.on === true).length;
        crown.token.set({ owner: side, counts: { units: way.units.length, charged } });
        this.place(s, crown, side, way.pose, o, 1);
        this.note(s, way.units[0]?.team ?? '', crown, way.pose, o, spots, picks);
      }
      if (units.length === 0) continue;
      const charged = units.filter((u) => at(u.charge, t)?.on === true).length;
      const pose = this.places.farPose(s, side);
      const crown = this.crown(`${s.key}:${String(side)}`);
      crown.token.set({ owner: side, counts: { units: units.length, charged } });
      const scale = this.place(s, crown, side, pose, o, 1);
      const over = {
        ...pose,
        y: pose.y + (crown.token.top * scale + CHEVRON.over - CHEVRON.apart),
      };
      const sum = (list: 'up' | 'down'): number =>
        units.reduce((n, u) => n + (at(u[list], t)?.n ?? 0), 0);
      this.chevron('up', sum('up'), over, o, 1);
      this.chevron('down', sum('down'), over, o, 1);
      const ids = new Set(units.map((u) => u.team));
      for (const id of ids) this.note(s, id, crown, pose, o, spots, picks);
    }
  }

  /** Where the helmet with a number of an own group is, for the selection and the pointer. */
  private note(
    s: Story,
    id: string,
    crown: Crown,
    pose: Pose,
    o: Point,
    spots: Map<string, TokenSpot>,
    picks: Fighter[],
  ): void {
    if (!s.taken.has(id) || !s.units.some((u) => u.team === id && u.side === this.me)) return;
    const z = this.places.zoom;
    const { side, width } = crown.token;
    const scale = crown.view.scale.x / z;
    const spot = { x: (o.x + pose.x) / z, y: (o.y + pose.y) / z, side, width, scale };
    spots.set(id, spot);
    picks.push({ id, node: s.node, x: spot.x, y: spot.y, half: (side * scale) / 2 });
  }

  /**
   * Hit: it breaks up and is gone, nothing of it stays that could be taken for a spent one. Once the
   * fight is decided it lies where it was hit (`fallenView.ts`).
   */
  private fall(u: Unit, on: number, pose: Pose, falls: number, o: Point): void {
    const q = easeOutQuad(falls);
    this.helmet(u.side, on, { ...pose, s: pose.s * (1 - 0.35 * q) }, o, (1 - q) ** 1.5, 3 * q);
  }

  /** The fight is decided: the unit runs under the helmet of its group and is one with it. */
  private closing(s: Story, u: Unit, h: Helm, on: number, from: Pose, t: number, o: Point): void {
    const q = clamp((t - h.t0) / (h.t1 - h.t0));
    const to = this.places.helmPose(s, h, h.t0);
    const e = easeTravel(q);
    const pose = { ...from, x: mix(from.x, to.x, e), y: mix(from.y, to.y, e) };
    this.helmet(u.side, on, pose, o, 1 - clamp((q - 0.72) / 0.28));
  }

  /** The survivors under one helmet with its number: the map's own piece, at the size it has there. */
  private big(
    s: Story,
    h: Helm,
    t: number,
    o: Point,
    spots: Map<string, TokenSpot>,
    picks: Fighter[],
  ): void {
    if (t < h.t0 || t >= h.gone) return;
    const ticks = Math.min(2.4, h.t1 - h.t0);
    const rise = this.places.far ? 1 : clamp((t - (h.t1 - ticks)) / ticks);
    if (rise <= 0) return;
    const crown = this.crown(h);
    const n = at(h.counts, t) ?? h.counts[0];
    crown.token.set({
      owner: h.side,
      counts: { units: n?.units ?? 0, charged: n?.charged ?? 0 },
    });
    const pose = this.places.helmPose(s, h, t);
    this.place(s, crown, h.side, pose, o, 0.6 + 0.4 * easeSettle(rise));
    const leaves = h.lost ? 1 - clamp((t - (h.gone - BEAT.fade)) / BEAT.fade) : 1;
    crown.view.alpha = Math.min(1, rise * 1.6) * leaves;
    for (const id of new Set(h.units.map((u) => u.team)))
      this.note(s, id, crown, pose, o, spots, picks);
  }

  private crown(key: Helm | string): Crown {
    let crown = this.tokens.get(key);
    if (crown === undefined) {
      const token = new Token(this.kit, this.labelResolution);
      token.setLabel(true);
      const view = this.crowd.addChild(new Container());
      view.addChild(token.view);
      crown = { token, view, used: true };
      this.tokens.set(key, crown);
    }
    crown.used = true;
    crown.view.alpha = 1;
    return crown;
  }

  /** Puts a big helmet at `pose`; in a city it is a little smaller, inside the edge. Returns its scale. */
  private place(
    s: Story,
    { token, view }: Crown,
    side: PlayerId,
    pose: Pose,
    o: Point,
    swell: number,
  ): number {
    let fit = 1;
    if (s.node !== null) {
      const inside = helmetFit(
        side === this.me ? 'own' : 'enemy',
        helmetWidth(token.side, true),
        fitReach(this.world.radiusOf(s.node)),
      );
      const out = clamp(Math.hypot(pose.x, pose.y) / Math.max(1, this.places.ringOf(s)));
      fit = mix(inside / token.width, 1, out);
    }
    const scale = symbolScale(token.side, this.places.zoom) * this.places.zoom * fit * swell;
    view.position.set(o.x + pose.x, o.y + pose.y);
    view.scale.set(scale);
    return scale;
  }

  // --- Sprites ----------------------------------------------------------------------------------------

  private sprite(pool: Pool, spec: BakeSpec): BakedSprite {
    let sprite = pool.list[pool.used];
    if (sprite === undefined) {
      sprite = pool.parent.addChild(this.cache.sprite());
      pool.list.push(sprite);
    }
    pool.used++;
    sprite.set(spec);
    sprite.visible = true;
    sprite.rotation = 0;
    sprite.alpha = 1;
    return sprite;
  }

  private spec(key: string, make: () => BakeSpec): BakeSpec {
    let spec = this.specs.get(key);
    if (spec === undefined) {
      spec = make();
      this.specs.set(key, spec);
    }
    return spec;
  }

  private colorOf(side: PlayerId): number {
    return ownerColor(this.colours, side);
  }

  private helmet(side: PlayerId, on: number, pose: Pose, o: Point, alpha = 1, dy = 0): void {
    const { face } = pose;
    const put = (state: 'charged' | 'empty', a: number): void => {
      const spec = this.spec(`${state}:${String(side)}`, () =>
        helmetChipSpec(state, side !== this.me, this.colorOf(side)),
      );
      const sprite = this.sprite(this.helmets, spec);
      sprite.position.set(o.x + pose.x, o.y + pose.y + dy);
      const wide = Math.abs(face) < 0.12 ? 0.12 * Math.sign(face || 1) : face;
      sprite.scale.set(wide * pose.s, pose.s);
      sprite.alpha = a;
    };
    if (on < 1) put('empty', alpha);
    if (on > 0) put('charged', alpha * on);
  }

  /** `n` chevrons over a helmet; none for 0. */
  private chevron(dir: BadgeDir, n: number, pose: Pose, o: Point, alpha = 1, dy = 0): void {
    if (n <= 0 || alpha <= 0) return;
    const spec = this.spec(`${dir}:${String(n)}`, () => chevronBadgeSpec(dir, n, CHEVRON.size));
    const sprite = this.sprite(this.marks, spec);
    const over = CHEVRON.over + (Math.min(3, n) - 1) * CHEVRON.more;
    sprite.position.set(o.x + pose.x, o.y + pose.y - over * pose.s + dy);
    sprite.scale.set(pose.s);
    sprite.alpha = alpha;
  }

  private hair(width: number): number {
    return Math.max(width, 1 / this.resolution);
  }

  // --- Under the helmets ------------------------------------------------------------------------------

  /** The arcs of the attack and the ring of a city that has held: drawn again only when they change. */
  private drawGround(stories: readonly Story[], t: number, reduced: boolean): void {
    const key: string[] = [];
    const jobs: (() => void)[] = [];
    for (const s of stories) {
      if (s.node === null) continue;
      const o = this.places.origin(s);
      if (t < s.calm) {
        const goes = s.end === null ? 1 : 1 - clamp((t - s.end - SIEGE.stay) / SIEGE.out);
        for (const [edge, since] of this.places.roads(s)) {
          const alpha = Math.min(goes, reduced ? 1 : clamp((t - since) / SIEGE.in));
          if (alpha <= 0) continue;
          const foot = this.world.figureBox(s.node) === null ? '' : 'f';
          key.push(`${s.key}/${String(edge)}/${alpha.toFixed(3)}${foot}`);
          jobs.push(() => {
            this.siege(s, edge, alpha, o);
          });
        }
      }
      for (const fx of s.fx) {
        if (fx.kind !== 'verdict' || (fx.result !== 'held' && fx.result !== 'bounced')) continue;
        const q = (t - fx.t0) / HELD;
        if (reduced || q < 0 || q >= 1) continue;
        key.push(`${s.key}/held/${q.toFixed(3)}`);
        jobs.push(() => {
          this.held(s, q, o);
        });
      }
    }
    const joined = key.length === 0 ? '' : `${String(this.places.zoom)}|${key.join('|')}`;
    if (joined === this.underKey) return;
    this.underKey = joined;
    this.under.clear();
    for (const job of jobs) job();
  }

  /**
   * The sign of the attack at the city: the arc of a planned attack (`RIBBON_ENGRAVED.attack`), in the
   * colour of who attacks, at a road they came by. It tells a fight for a city from one on a road.
   */
  private siege(s: Story, edge: number, alpha: number, o: Point): void {
    const A = RIBBON_ENGRAVED.attack;
    const M = RIBBON_ENGRAVED.march;
    const z = this.places.zoom;
    const r = this.places.ringOf(s) + FINE_RING.r2 * z;
    const g = this.under;
    const color = this.colorOf(s.outer);
    const a = this.places.roadAngle(s, edge);
    const on = (angle: number, d: number): Point => ({
      x: o.x + Math.cos(angle) * d,
      y: o.y + Math.sin(angle) * d,
    });
    // The arc gives way to the laurel or the star on the edge and to the figure at the foot: it slides
    // until all of it is free.
    const sign = this.signAt(s);
    const foot = s.node === null ? null : this.world.figureBox(s.node);
    const free = (x: number, y: number): boolean =>
      (sign === null || Math.hypot(x - sign.x, y - sign.y) > sign.size + 3) &&
      (foot === null ||
        o.x + x < foot.x * z - 3 ||
        o.x + x > (foot.x + foot.w) * z + 3 ||
        o.y + y < foot.y * z ||
        o.y + y > (foot.y + foot.h) * z);
    const half = A.span * 0.8;
    const clear = (mid: number): boolean =>
      Array.from({ length: 13 }, (_, i) => on(mid - half + (half * i) / 6, r)).every((p) =>
        free(p.x - o.x, p.y - o.y),
      );
    let mid = a;
    for (let i = 1; !clear(mid) && i < 60; i++)
      mid = a + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 0.05;
    const [first, last] = [mid - half, mid + half];
    const draw = (wide: number, tint: number): void => {
      const from = on(first, r);
      g.moveTo(from.x, from.y).arc(o.x, o.y, r, first, last);
      for (const e of [first, last]) {
        const p = on(e, r - A.tick * z);
        const q = on(e, r + A.tick * z);
        g.moveTo(p.x, p.y).lineTo(q.x, q.y);
      }
      g.stroke({ width: this.hair((A.width + wide) * z), color: tint, alpha, cap: 'butt' });
    };
    draw(FINE_RING.casing, CASING);
    draw(0, color);
    // The point of the attack: one chevron of the planned one, into the city.
    const tip = clamp(a, first + 0.3, last - 0.3);
    const [c, n] = [Math.cos(tip), Math.sin(tip)];
    const p = on(tip, r + 1.5 * z);
    const k = 1.25 * z;
    const corners: readonly (readonly [number, number])[] = [
      [-M.tip, 0],
      [M.back, -M.side],
      [M.notch, 0],
      [M.back, M.side],
    ];
    g.poly(corners.flatMap(([f, w]) => [p.x + (c * f - n * w) * k, p.y + (n * f + c * w) * k]))
      .stroke({ width: M.casing * z, color: CASING, alpha, join: 'round' })
      .fill({ color, alpha });
  }

  /** The sign up right on the edge of the city of `s`, CSS px from its middle. */
  private signAt(s: Story): (Point & { readonly size: number }) | null {
    const node = s.node === null ? undefined : this.map.nodes[s.node];
    if (node === undefined || node.kind === 'province') return null;
    const radius = this.world.radiusOf(node.id);
    if (node.capital_of !== null) return starAt(radius, this.places.zoom);
    return node.vp > 0 ? laurelAt(radius, this.places.zoom) : null;
  }

  /** The city holds: its edge closes once in ink. */
  private held(s: Story, q: number, o: Point): void {
    const { k } = this.places.field(s);
    const r = this.places.ringOf(s) + 7 * k - 5 * k * easeSettle(q);
    this.under
      .circle(o.x, o.y, r)
      .stroke({ width: 4.4, color: CASING, alpha: 0.8 * (1 - q) })
      .circle(o.x, o.y, r)
      .stroke({ width: 1.8, color: INK, alpha: 1 - q });
  }

  // --- Effects ----------------------------------------------------------------------------------------

  private effect(s: Story, fx: Fx, t: number, o: Point, tickHz: number): void {
    const age = t - fx.t0;
    if (age < 0) return;
    const { k } = this.places.field(s);
    // A shot leaves and lands at the front of the helmet; a bonus shot leaves from its chevron.
    const lift = (p: Pose, bonus: boolean): Point =>
      bonus
        ? { x: o.x + p.x, y: o.y + p.y - 13 * p.s }
        : { x: o.x + p.x + p.face * 8 * p.s, y: o.y + p.y - 2 * p.s };
    // The chevron of a bonus shot leaves as its octagram.
    const spend = (u: Unit): void => {
      if (age < 2)
        this.chevron('up', 1, this.places.poseOf(s, u, fx.t0), o, 1 - age / 2, -5 * age * k);
    };
    const seconds = age / Math.max(1, tickHz);
    switch (fx.kind) {
      case 'meet': {
        if (age >= BEAT.meet + SPARK) return;
        const [a, b] = fx.from;
        const pa = lift(this.places.poseOf(s, a, fx.t0), fx.bonus[0]);
        const pb = lift(this.places.poseOf(s, b, fx.t0), fx.bonus[1]);
        if (fx.bonus[0]) spend(a);
        if (fx.bonus[1]) spend(b);
        if (age < BEAT.meet) {
          const q = easeOutQuad(age / BEAT.meet) * 0.5;
          this.shot(a.side, pa, pb, q, fx.bonus[0], seconds, k);
          this.shot(b.side, pb, pa, q, fx.bonus[1], seconds, k);
          return;
        }
        const angle = Math.atan2(pb.y - pa.y, pb.x - pa.x);
        this.glance(archPoint(pa, pb, 0.5, k * 0.8), (age - BEAT.meet) / SPARK, a.side, k, angle);
        return;
      }
      case 'hit': {
        const flight = (fx.to.fell ?? fx.t0 + BEAT.hit) - fx.t0;
        if (age >= flight + SPARK) return;
        if (fx.bonus) spend(fx.from);
        const p = this.places.poseOf(s, fx.to, fx.t0 + Math.min(age, flight));
        const to = { x: o.x + p.x, y: o.y + p.y - 2 * k };
        if (age >= flight) {
          this.burst(to, (age - flight) / SPARK, fx.from.side, k);
          return;
        }
        const from = lift(this.places.poseOf(s, fx.from, fx.t0), fx.bonus);
        this.shot(fx.from.side, from, to, easeInOut(age / flight), fx.bonus, seconds, k);
        return;
      }
      case 'burn': {
        if (age > BEAT.burn + 1) return;
        const p = this.places.poseOf(s, fx.unit, t);
        this.burn(p, o, age / (BEAT.burn + 1), fx.unit.side, k, this.wayOut(s, fx.unit, fx.t0, k));
        return;
      }
      case 'pay':
        if (age <= BEAT.pay + 4)
          this.pay(o, age / BEAT.pay, fx.helm.side, k, this.places.ringOf(s));
        return;
      case 'owe':
        if (age <= BEAT.owe + 1) this.owe(o, age / (BEAT.owe + 1), k);
        return;
      case 'verdict':
        return;
    }
  }

  /** The Graphics of the shots, which is cleared in the next frame. */
  private ink(): Graphics {
    this.drewLines = true;
    return this.lines;
  }

  private shot(
    side: PlayerId,
    from: Point,
    to: Point,
    q: number,
    bonus: boolean,
    seconds: number,
    k: number,
  ): void {
    const g = this.ink();
    const color = this.colorOf(side);
    const pts = etchPoints(from, to, q, k * 0.8);
    const head = pts.at(-1);
    if (head === undefined) return;
    g.poly(
      pts.flatMap((p) => [p.x, p.y]),
      false,
    ).stroke({ width: 4 * k, color: CASING, alpha: 0.9, cap: 'round', join: 'round' });
    const width = this.hair(1.9 * k);
    pts.slice(1).forEach((b, i) => {
      const a = pts[i];
      if (a === undefined) return;
      g.moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width, color, alpha: (i + 1) / pts.length, cap: 'round' });
    });
    if (bonus) {
      const angles = octaAngles(seconds);
      const size = ((9.5 * k) / OCTA_LOOK.inner) * Math.min(1, 0.6 + q * 2);
      for (const part of ['outer', 'inner'] as const) {
        const spec = this.spec(`${part}:${String(side)}`, () =>
          octagramSpec(part, side !== this.me, color),
        );
        const sprite = this.sprite(this.marks, spec);
        sprite.position.set(head.x, head.y);
        sprite.rotation = angles[part];
        sprite.scale.set(size);
      }
      return;
    }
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
      .stroke({ width: this.hair(1), color: INK, join: 'round' });
  }

  /** The two shots cancel: both curl away and go out, ink ticks round the spot. */
  private glance(p: Point, q: number, first: PlayerId, k: number, angle: number): void {
    const g = this.ink();
    const alpha = 1 - easeOutQuad(q);
    const e = easeOut(q);
    const back = Math.cos(angle) >= 0;
    const r = 6 * k;
    for (const [way, side] of [
      [-1, first],
      [1, foeOf(first)],
    ] as const) {
      const c = { x: p.x, y: p.y + way * r };
      const a0 = -way * (Math.PI / 2);
      const a1 = a0 + Math.PI * 1.2 * e * (back ? -1 : 1);
      for (const [width, color] of [
        [3.6 * k, CASING],
        [this.hair(1.7 * k), this.colorOf(side)],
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
    g.stroke({ width: this.hair(1.3 * k), color: INK, alpha, cap: 'round' });
  }

  /** A shot strikes: a ring of ticks, every other one in the colour of who shot. */
  private burst(p: Point, q: number, side: PlayerId, k: number): void {
    const g = this.ink();
    const r = (6 + 13 * easeOut(q)) * k;
    const alpha = 1 - q;
    const ticks = (which: number | null): Graphics => {
      for (let j = 0; j < 12; j++) {
        if (which !== null && j % 2 !== which) continue;
        const [c, n] = [Math.cos((j / 6) * Math.PI), Math.sin((j / 6) * Math.PI)];
        g.moveTo(p.x + c * r * 0.62, p.y + n * r * 0.62).lineTo(p.x + c * r, p.y + n * r);
      }
      return g;
    };
    ticks(null).stroke({ width: 3.4 * k, color: CASING, alpha: alpha * 0.8, cap: 'round' });
    ticks(0).stroke({ width: this.hair(1.4 * k), color: INK, alpha, cap: 'round' });
    ticks(1).stroke({ width: this.hair(1.4 * k), color: this.colorOf(side), alpha, cap: 'round' });
  }

  /**
   * The way the charge taken by the plains leaves its helmet, radians from straight down: the smallest
   * turn that keeps it off names, buildings, cities and other units.
   */
  private wayOut(s: Story, unit: Unit, t: number, k: number): number {
    const known = this.outs.get(unit);
    if (known !== undefined) return known;
    const o = this.places.origin(s);
    const from = this.places.poseOf(s, unit, t);
    const ring = this.places.ringOf(s);
    const units = PLAYERS.flatMap((side) => standing(s, side, t))
      .filter((u) => u !== unit)
      .map((u) => this.places.poseOf(s, u, t));
    const view = at(s.epochs, t)?.view;
    const blocks =
      view === undefined ? [] : this.world.blocks(this.places.zoom, s.node, view, s.road);
    const cost = (turn: number): number => {
      let sum = Math.abs(turn);
      for (const d of [16, 22, 29]) {
        const x = from.x - Math.sin(turn) * d * k;
        const y = from.y + Math.cos(turn) * d * k;
        if (!this.places.far)
          for (const u of units) if (Math.hypot(u.x - x, u.y - y) < 17 * k) sum += 4;
        if (ring > 0 && Math.hypot(x, y) < ring + 9 * k) sum += 4;
        for (const b of blocks)
          if (o.x + x > b.x0 - 8 && o.x + x < b.x1 + 8 && o.y + y > b.y0 - 8 && o.y + y < b.y1 + 8)
            sum += 5;
      }
      return sum;
    };
    const turns = Array.from(
      { length: 13 },
      (_, i) => ((i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 9,
    );
    const best = turns.reduce((a, b) => (cost(b) < cost(a) - 1e-6 ? b : a));
    this.outs.set(unit, best);
    return best;
  }

  private lozenge(g: Graphics, x: number, y: number, h: number): Graphics {
    return g.poly([x, y - h, x + h, y, x, y + h, x - h, y]);
  }

  /** The plains take a charge: the red chevron goes down through its helmet and drives the charge out. */
  private burn(pose: Pose, o: Point, q: number, side: PlayerId, k: number, way: number): void {
    const e = easeInOut(clamp(q / 0.7));
    const x = o.x + pose.x;
    const y = o.y + pose.y;
    const alpha = 1 - clamp((q - 0.74) / 0.26);
    // The chevron comes from its place over the helmet to the middle of it, then follows the charge.
    const drop = -CHEVRON.over + 34 * e;
    if (q > 0.24) {
      const g = this.ink();
      const d = (Math.max(2, drop + 1) + 7) * k;
      const gx = x - Math.sin(way) * d;
      const gy = y + Math.cos(way) * d;
      this.lozenge(g, gx, gy, 7.6 * k).fill({ color: CASING, alpha });
      this.lozenge(g, gx, gy, 5.6 * k)
        .fill({ color: this.colorOf(side), alpha })
        .stroke({ width: this.hair(1), color: INK, alpha });
    }
    const out = Math.max(0, drop) * k;
    const cy = drop < 0 ? drop * k : Math.cos(way) * out;
    const s = pose.s * (1 + 0.25 * Math.sin(Math.PI * clamp(q / 0.7)));
    const mark = { ...pose, x: pose.x - Math.sin(way) * out, y: pose.y + cy + CHEVRON.over * s, s };
    this.chevron('down', 1, mark, o, alpha);
  }

  /** The charge of a capture: it rises out of the helmet, breaks, and its edge runs into the city's. */
  private pay(o: Point, q: number, side: PlayerId, k: number, ring: number): void {
    const g = this.ink();
    const top = o.y - 25 * k;
    if (q < 0.5) {
      const y = mix(o.y - 4 * k, top, easeOut(q / 0.5));
      this.lozenge(g, o.x, y, 9.2 * k).fill(CASING);
      this.lozenge(g, o.x, y, 7 * k)
        .fill(this.colorOf(side))
        .stroke({ width: this.hair(1.1), color: INK });
      return;
    }
    const e = clamp((q - 0.5) / 0.9);
    const y = mix(top, o.y, clamp(e * 2.4));
    const h = mix(8 * k, ring * 1.05, easeSettle(e));
    for (const [color, w] of [
      [CASING, 4],
      [INK, 1.6],
    ] as const)
      this.lozenge(g, o.x, y, h).stroke({
        width: this.hair(w),
        color,
        alpha: 1 - e,
        join: 'miter',
      });
  }

  /** No charge to pay with: over the helmet the place of the charge stays empty, and is asked for twice. */
  private owe(o: Point, q: number, k: number): void {
    const g = this.ink();
    const y = o.y - 25 * k;
    const alpha = Math.min(1, q * 8, (1 - q) * 5);
    const h = 8 * k * (1 + 0.16 * Math.max(0, Math.sin(q * Math.PI * 4)));
    this.lozenge(g, o.x, y, h + 3 * k).fill({ color: CASING, alpha });
    this.lozenge(g, o.x, y, h)
      .fill({ color: DARK_PLATE, alpha })
      .stroke({ width: this.hair(1.6), color: WARN, alpha });
    g.moveTo(o.x - h * 0.42, y + h * 0.42)
      .lineTo(o.x + h * 0.42, y - h * 0.42)
      .stroke({ width: this.hair(1.8), color: WARN, alpha, cap: 'round' });
  }
}

/** A helmet with a number and the container that places it. */
interface Crown {
  readonly token: Token;
  readonly view: Container;
  used: boolean;
}
