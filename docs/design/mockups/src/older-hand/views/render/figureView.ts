import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { RenderEnemy } from '@client/net/interpolate.ts';
import type { EdgeView, MapFile, PlayerId } from '@client/protocol.gen.ts';
import { symbolScale, type Point } from '@client/render/camera.ts';
import {
  aim,
  cameOutOfFog,
  dissolveAlpha,
  entryMarks,
  FIGURE,
  headCorners,
  plateAlpha,
  plateScale,
  heading,
  plateText,
  POINTER_TURN,
  pointerShare,
} from '@client/render/figureLayout.ts';
import { borderPermille, borderPoint } from '@client/render/fogLayout.ts';
import { edgeEnds, edgePoint, LANE_OFFSET, sideways } from '@client/render/layout.ts';
import { reducedMotion } from '@client/render/motion.ts';
import { BG, JUMP_STEP_S, NODE_RADIUS, PAPER, PLATE_FILL } from '@client/render/style.ts';
import type { Held } from '@client/render/linePlace.ts';
import { plateShare, type Box } from '@client/render/lineWait.ts';
import { edgeReach } from '@client/render/placeLayout.ts';
import { LaneTurns } from '@client/render/laneTurn.ts';
import { knownOfFigure } from '@client/render/rangeLabel.ts';
import { spreadApart, type SpreadItem } from '@client/render/spread.ts';
import { Token, type EntityKit } from '@client/render/shapes.ts';
import { hand } from '../../hand.ts';
import { drawBarb, drawEntry, drawWake, PLATE, plateBack, plateWords, reach, sizes } from '../../figure.ts';

/** How far out the pointer head stands, clear of the brim of the helmet (world units, #775). */
const HELMET_HEAD_PUSH = 9;

/** Farther than this from the middle of a place no plate can touch its signs, CSS px. */
const PLATE_REACH = 220;

const ORIGIN: Point = { x: 0, y: 0 };
const NOWHERE: ReadonlyMap<string, Held> = new Map();
const NOTHING: ReadonlySet<string> = new Set();
const UNTOLD: readonly EdgeView[] = [];

/** Whether the half `half` of a road is in fog; a road the view says nothing of counts as fogged. */
function fogged(road: EdgeView | undefined, half: 0 | 1): boolean {
  return road === undefined || road.halves[half].detail === 'fog';
}

/** One enemy figure on a half of a road: its container sits on its lane of the road. */
interface Figure {
  /** The road it is drawn on now. */
  edge: number;
  readonly view: Container;
  readonly token: Token;
  readonly head: Graphics;
  /** The wake behind the helmet (pointer B). */
  readonly wake: Graphics;
  /** What the pointer was drawn for: its brim and its scale. */
  drawn: string;
  readonly plate: Container;
  readonly plateBack: Graphics;
  readonly plateText: Text;
  /** The width of the plate now, units of the token. */
  plateWidth: number;
  /** It is opaque this far from a border point with fog behind it, world units. */
  readonly reach: number;
  stamp: number;
}

/** A figure that came out of the fog: its ring and tick on the border point. */
interface Entry {
  readonly edge: number;
  readonly half: 0 | 1;
  /** Render tick the figure was first seen at. */
  readonly tick: number;
}

/**
 * The enemy figures of the roads in sight (DEC-33), EF2 "Pointer" with "Dissolve and marks" (#354,
 * ui-style 27): every figure of the frame is a ▽ token (the level by its outline and its «?»), a solid
 * pointer head in front of it, aimed from the figure at the node it goes to (`toward_b`, #1158), and a plate with the level
 * under it («4 · 3●» exact, «3-5» range, none at presence). Where the other half of its road is in fog,
 * the figure fades in over `FIGURE.dissolve` units from the border point, so it never pops out of the
 * haze. A figure first seen near such a point came out of the fog there: one ring spreads from the point
 * and a tick stays on it for 2 s. A figure the client drew until now in another way (a line-up of a
 * fight gives it back) goes on as it was, and after a jump of the picture nobody is seen to arrive.
 * Leaving into the fog is the memory ghost of the half (`FogView`), which carries a dashed tick on the
 * same point.
 *
 * Everything is drawn from the frame's `RenderEnemy`: position, direction and level are the server's.
 * By a city the pointer goes: it is gone by the time its tip would run onto the ring of the city it
 * goes to, and comes once its tail is clear of the ring of the one it left, fading over the length of
 * its head, by distance alone. It also goes before it would turn far from the way of its road
 * (`POINTER_TURN`), so it never lies on a city and never twists to aim at one close by.
 * A new `id` is a new figure; a figure that is gone is destroyed. Pools: the figure objects live as
 * long as the figure, the marks are one Graphics redrawn each frame.
 */
export class FigureView {
  private readonly figures = new Map<string, Figure>();
  private readonly entries: Entry[] = [];
  private readonly turns = new LaneTurns();
  private readonly marks = new Graphics({ label: 'figure-marks' });
  private readonly style: TextStyle;
  private stamp = 0;
  private cameraScale = 1;
  /** The render tick of the last update; `null`: none yet. */
  private lastTick: number | null = null;
  /** The roads of the view now and of the one before. */
  private roads = UNTOLD;
  private roadsBefore = UNTOLD;
  /** The marks Graphics holds something now. */
  private marked = false;
  private signsOf: (node: number) => readonly Box[] = () => [];

  constructor(
    private readonly map: MapFile,
    private readonly layer: Container,
    /** Where the ring and the tick on a border point go (the layer of the enemy figures keeps only figures). */
    marksLayer: Container,
    private readonly kit: EntityKit,
    private readonly enemy: PlayerId,
    private labelResolution: number,
    /** Radius of a city now (`CityView.radiusOf`): its ring is where a pointer is gone. */
    private readonly radiusOf: (node: number) => number = () => NODE_RADIUS,
  ) {
    this.style = new TextStyle({
      fontFamily: 'system-ui, sans-serif',
      fontSize: FIGURE.plate.fontSize,
      fontWeight: '700',
      fill: PAPER,
      ...(hand.plate === 'now' ? {} : PLATE.style),
    });
    marksLayer.addChild(this.marks);
  }

  /** What stands on and round a place, CSS px from its middle: a plate does not lie on it. */
  setSigns(signsOf: (node: number) => readonly Box[]): void {
    this.signsOf = signsOf;
  }

  /** Every token of a figure (for the labels' resolution and the swell of a hit). */
  tokens(): Token[] {
    return [...this.figures.values()].map((figure) => figure.token);
  }

  labels(): Text[] {
    return [...this.figures.values()].flatMap((f) => [...f.token.labels(), f.plateText]);
  }

  setLabelResolution(resolution: number): void {
    this.labelResolution = resolution;
    for (const figure of this.figures.values()) figure.plateText.resolution = resolution;
  }

  /** Where each figure is drawn now, by its road (the effects of a fight go over them). */
  spots(): { id: string; edge: number; at: Point; token: Token; view: Container }[] {
    return [...this.figures].map(([id, f]) => ({
      id,
      edge: f.edge,
      at: { x: f.view.x, y: f.view.y },
      token: f.token,
      view: f.view,
    }));
  }

  /**
   * The figures of this frame. `tick` is the render tick, `tickHz` its rate, `cameraScale` the zoom;
   * `held`: where those stand that a fight holds back, world units by id (`LinePlaces.held`);
   * `drawn`: those the line-ups drew in the frame before; `roads`: the roads of the view, for their fog.
   */
  update(
    enemies: readonly RenderEnemy[],
    tick: number,
    tickHz: number,
    cameraScale: number,
    stamp: number,
    held: ReadonlyMap<string, Held> = NOWHERE,
    drawn: ReadonlySet<string> = NOTHING,
    roads: readonly EdgeView[] = UNTOLD,
  ): void {
    this.stamp = stamp;
    this.cameraScale = cameraScale;
    // The first frame, a replay sought or a reconnect: who stands there was not seen to arrive.
    const last = this.lastTick;
    const jumped = last === null || tick < last - 1e-6 || tick - last > tickHz * JUMP_STEP_S;
    this.lastTick = tick;
    if (jumped) this.entries.length = 0;
    if (roads !== this.roads) {
      this.roadsBefore = this.roads === UNTOLD ? roads : this.roads;
      this.roads = roads;
    }
    const placed: {
      figure: Figure;
      counted: boolean;
      pointer: number;
      item: SpreadItem;
      city: Point;
      left: Point;
      along: Point;
    }[] = [];
    for (const { edge, figure, pos } of enemies) {
      const ends = edgeEnds(this.map, edge);
      if (ends === undefined) continue;
      const border = borderPermille(this.map, edge);
      const length = Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y);
      const distance = (Math.abs(pos - border) / 1000) * length;
      // On the border point itself it is in the half it goes into, or it flashes opaque there for a tick.
      const onto = hand.entry !== 'now' && pos === border && !figure.toward_b;
      const half = pos < border || onto ? 0 : 1;
      // Behind the border point is fog: only then there is haze to come out of or to go into.
      const hazy = fogged(this.roads[edge], half === 0 ? 1 : 0);
      let entry = this.figures.get(figure.id);
      if (entry === undefined) {
        const known = drawn.has(figure.id);
        // One drawn until now is opaque here, wherever that is, and only fades further into the fog.
        const reach = known ? Math.min(FIGURE.dissolve, Math.max(1, distance)) : FIGURE.dissolve;
        entry = this.create(edge, reach);
        this.figures.set(figure.id, entry);
        const before = this.roadsBefore[edge];
        const out = hazy || fogged(before, 0) || fogged(before, 1);
        if (!jumped && !known && out && cameOutOfFog(distance)) {
          this.entries.push({ edge, half: hand.entry === 'now' ? half : figure.toward_b ? 1 : 0, tick });
        }
      }
      entry.stamp = stamp;
      // It may have gone on through a city onto another road (#1159).
      entry.edge = edge;
      const { token } = entry;
      const { counts, range } = knownOfFigure(figure);
      token.set({ owner: this.enemy, counts, range, inside: false, rangeInside: true });
      const scale = symbolScale(token.side, cameraScale);
      entry.view.scale.set(scale);
      this.setPlate(entry, hand.plate === 'now' ? plateText(figure) : plateWords(figure));
      // Held back it does not fade as the match takes it over the border point.
      const shown = hazy ? dissolveAlpha(distance, entry.reach) : 1;
      const back = held.get(figure.id);
      entry.view.alpha = back === undefined ? shown : Math.max(shown, entry.view.alpha);
      const at = edgePoint(ends.a, ends.b, true, pos);
      const [from, to] = figure.toward_b ? [ends.a, ends.b] : [ends.b, ends.a];
      const beside = sideways(from, to, at, LANE_OFFSET);
      const lane =
        back ??
        this.turns.place(
          figure.id,
          `${String(edge)}:${String(figure.toward_b)}`,
          at,
          { x: beside.x - at.x, y: beside.y - at.y },
          ((figure.toward_b ? pos : 1000 - pos) / 1000) * length,
          stamp,
        );
      entry.view.position.set(lane.x, lane.y);
      // Figures at the same place must not hide each other (#547): the plate hangs under the token.
      placed.push({
        figure: entry,
        counted: counts !== null,
        pointer: back?.pointer ?? 1,
        city: to,
        left: from,
        along: heading(ends.a, ends.b, figure.toward_b),
        item: {
          at: lane,
          normal: sideways(from, to, ORIGIN, 1),
          radius: (token.side * 0.55 + FIGURE.plate.height / 2) * scale,
        },
      });
    }
    const places = spreadApart(placed.map((p) => p.item));
    placed.forEach(({ figure, counted, pointer, city, left, along }, i) => {
      const at = places[i];
      if (at !== undefined) figure.view.position.set(at.x, at.y);
      // From where the figure stands now, not along its road (#1158).
      const dir = aim(figure.view.position, city, along);
      figure.head.rotation = Math.atan2(dir.y, dir.x);
      if (hand.pointer !== 'now') {
        this.point(figure, dir, { city, left, along }, pointer, cameraScale);
        this.clearSigns(figure, counted, cameraScale);
        return;
      }
      // A held one keeps what its line-up gives it, unless it stands on a city.
      const byCities = this.pointerByCities(figure, dir, { city, left, along }, cameraScale);
      figure.head.alpha = Math.min(pointer, byCities);
      this.clearSigns(figure, counted, cameraScale);
    });
    for (const [id, figure] of this.figures) {
      if (figure.stamp === stamp) continue;
      figure.view.destroy({ children: true });
      this.figures.delete(id);
    }
    this.turns.sweep(stamp);
    this.drawMarks(tick, tickHz);
  }

  destroy(): void {
    this.marks.destroy();
    for (const figure of this.figures.values()) figure.view.destroy({ children: true });
    this.figures.clear();
    this.style.destroy();
  }

  /**
   * The plate goes before it lies on the figure, the store, the name or a sign of either end of the road
   * (#1136); what it says moves into the helmet meanwhile, a number and a range (#1156).
   */
  private clearSigns(figure: Figure, counted: boolean, cameraScale: number): void {
    const { view, plate, token, edge } = figure;
    const road = this.map.edges[edge];
    // The plate hangs under the token, under the strap of the helmet, and keeps a least size on the screen.
    const s = view.scale.x * cameraScale;
    const q = plateScale(s);
    plate.scale.set(q);
    plate.y = Math.max(
      FIGURE.plate.drop,
      token.bottom * token.view.scale.x + (FIGURE.plate.height * q) / 2 + (s > 0 ? 1 / s : 0),
    );
    let share = 1;
    if (plate.visible && road !== undefined) {
      const [w, h] = [(figure.plateWidth / 2) * q * s, (FIGURE.plate.height / 2) * q * s];
      for (const id of [road.a, road.b]) {
        const node = this.map.nodes[id];
        if (node === undefined) continue;
        const x = (view.x - node.x) * cameraScale;
        const y = (view.y - node.y) * cameraScale + plate.y * s;
        if (Math.hypot(x, y) > PLATE_REACH) continue;
        const box = { x0: x - w, y0: y - h, x1: x + w, y1: y + h };
        share = Math.min(share, plateShare(box, this.signsOf(id)));
      }
    }
    if (hand.plate !== 'now') {
      // The number and the range live in the helmet; the plate has the charges alone.
      plate.alpha = share;
      token.setLabel(true);
      token.setNumber(1);
      return;
    }
    plate.alpha = plateAlpha(share, counted);
    token.setLabel(plate.alpha < 1);
    token.setNumber(1 - plate.alpha);
  }

  /**
   * The share of the pointer left by the cities of the road of `figure`: the one it goes to (`city`)
   * and the one it `left`; `dir`: the way the pointer is aimed, `along`: the way of the road.
   */
  private pointerByCities(
    { view, edge }: Figure,
    dir: Point,
    { city, left, along }: { city: Point; left: Point; along: Point },
    cameraScale: number,
  ): number {
    const road = this.map.edges[edge];
    if (road === undefined) return 1;
    const k = view.scale.x;
    const { tip, length } = FIGURE.head;
    const [tail, front] = [(HELMET_HEAD_PUSH + tip - length) * k, (HELMET_HEAD_PUSH + tip) * k];
    const ring = (at: Point): number => {
      const id = [road.a, road.b].find((n) => {
        const node = this.map.nodes[n];
        return node?.x === at.x && node.y === at.y;
      });
      return edgeReach(id === undefined ? NODE_RADIUS : this.radiusOf(id), cameraScale);
    };
    // On the way in by the road left to go: the tip is never nearer to the city than that.
    const toGo = (city.x - view.x) * along.x + (city.y - view.y) * along.y;
    const ahead = toGo - front - ring(city);
    const behind = Math.hypot(view.x + dir.x * tail - left.x, view.y + dir.y * tail - left.y);
    const turn = (Math.acos(Math.min(1, dir.x * along.x + dir.y * along.y)) * 180) / Math.PI;
    return Math.min(
      pointerShare(ahead, length * k),
      pointerShare(behind - ring(left), length * k),
      pointerShare(POINTER_TURN.gone - turn, POINTER_TURN.gone - POINTER_TURN.full),
    );
  }

  /**
   * The new pointer: its size is that of the screen, it stands off the brim in its direction, and it goes only
   * in the last pixels before the ring, so it needs less room on the way.
   */
  private point(
    figure: Figure,
    dir: Point,
    { city, left, along }: { city: Point; left: Point; along: Point },
    held: number,
    cameraScale: number,
  ): void {
    const { view, token, head, wake } = figure;
    const road = this.map.edges[figure.edge];
    if (road === undefined) return;
    const px = view.scale.x * cameraScale;
    const [front, back] = [reach(token, dir), reach(token, { x: -dir.x, y: -dir.y })];
    const drawn = `${front.toFixed(1)}|${back.toFixed(1)}|${px.toFixed(3)}`;
    if (drawn !== figure.drawn) {
      figure.drawn = drawn;
      drawBarb(head, front, px, this.color);
      if (hand.pointer === 'B') drawWake(wake, back, px, this.color);
    }
    wake.rotation = head.rotation;
    const ring = (at: Point): number => {
      const id = [road.a, road.b].find((n) => {
        const node = this.map.nodes[n];
        return node?.x === at.x && node.y === at.y;
      });
      return edgeReach(id === undefined ? NODE_RADIUS : this.radiusOf(id), cameraScale) * cameraScale;
    };
    const s = cameraScale;
    const toGo = ((city.x - view.x) * along.x + (city.y - view.y) * along.y) * s - ring(city);
    const from = Math.hypot(view.x - left.x, view.y - left.y) * s - ring(left);
    const turn = (Math.acos(Math.min(1, dir.x * along.x + dir.y * along.y)) * 180) / Math.PI;
    const turned = pointerShare(POINTER_TURN.gone - turn, POINTER_TURN.gone - POINTER_TURN.full);
    const { gap, length, fade, wakeLength } = sizes(px);
    head.alpha = Math.min(held, turned, pointerShare(toGo - front * px - gap - length, fade), pointerShare(from + front * px, fade));
    wake.alpha = hand.pointer === 'B' ? Math.min(held, turned, pointerShare(from - back * px - gap - wakeLength, fade)) : 0;
  }

  private create(edge: number, reach: number): Figure {
    const view = new Container({ label: 'enemy-figure', alpha: 0 });
    const token = new Token(this.kit, this.labelResolution);
    const head = new Graphics();
    const wake = new Graphics();
    if (hand.pointer === 'now') this.drawHead(head);
    const plate = new Container({ visible: false });
    const plateBack = new Graphics();
    const text = new Text({
      text: '',
      style: this.style,
      anchor: 0.5,
      resolution: this.labelResolution,
    });
    plate.addChild(plateBack, text);
    plate.position.set(0, FIGURE.plate.drop);
    // The head is drawn first so the token covers its base.
    view.addChild(wake, head, token.view, plate);
    this.layer.addChild(view);
    return {
      edge,
      view,
      token,
      head,
      wake,
      drawn: '',
      plate,
      plateBack,
      plateText: text,
      plateWidth: 0,
      reach,
      stamp: this.stamp,
    };
  }

  /** The opponent's colour (DEC-49): the figures are always the opponent's. */
  private get color(): number {
    return this.kit.colours[this.enemy];
  }

  /** The head, pointing along +x: a figure only turns it (`rotation`). */
  private drawHead(g: Graphics): void {
    // The head stands out of the helmet, clear of the brim (#775).
    const points = headCorners({ x: 1, y: 0 }).flatMap((p) => [p.x + HELMET_HEAD_PUSH, p.y]);
    // A dark casing under the light outline: the head reads on the red of the enemy's territory.
    g.poly(points)
      .stroke({ width: 4, color: BG, join: 'round' })
      .poly(points)
      .fill(this.color)
      .stroke({ width: 1.6, color: PAPER, join: 'round' });
  }

  private setPlate(figure: Figure, text: string | null): void {
    figure.plate.visible = text !== null;
    if (text === null || figure.plateText.text === text) return;
    figure.plateText.text = text;
    if (hand.plate !== 'now') {
      figure.plateWidth = plateBack(figure.plateBack, figure.plateText, this.color);
      return;
    }
    const { height, padX } = FIGURE.plate;
    const width = figure.plateText.width + 2 * padX;
    figure.plateWidth = width;
    figure.plateBack
      .clear()
      .roundRect(-width / 2, -height / 2, width, height, 4)
      .fill({ color: PLATE_FILL, alpha: 0.95 })
      .stroke({ width: 1.4, color: this.color });
  }

  /** The ring and the tick of the figures that came out of the fog in the last 2 s, on their border points. */
  private drawMarks(tick: number, tickHz: number): void {
    const g = this.marks;
    // Nothing to draw and nothing drawn: no work every frame.
    if (this.entries.length === 0 && !this.marked) return;
    g.clear();
    this.marked = this.entries.length > 0;
    const reduced = reducedMotion();
    const { tickSeconds, tickHalf } = FIGURE.entry;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i];
      if (entry === undefined) continue;
      const age = tickHz > 0 ? (tick - entry.tick) / tickHz : tickSeconds;
      if (age >= tickSeconds) {
        this.entries.splice(i, 1);
        continue;
      }
      const at = borderPoint(this.map, entry.edge);
      const ends = edgeEnds(this.map, entry.edge);
      if (at === undefined || ends === undefined) continue;
      const marks = entryMarks(age, reduced);
      const dir = heading(ends.a, ends.b, entry.half === 1);
      // The visible half is the one the figure is in: the chevron points into it.
      const inward = entry.half === 0 ? { x: -dir.x, y: -dir.y } : dir;
      if (hand.entry !== 'now') {
        // Who comes out of the fog goes into the half you see: `dir` is its way.
        drawEntry(g, at, dir, age, reduced, this.color, this.cameraScale);
        continue;
      }
      if (marks.ring !== null) {
        g.circle(at.x, at.y, marks.ring.radius).stroke({
          width: 2.4,
          color: this.color,
          alpha: marks.ring.alpha,
        });
      }
      if (marks.tick !== null) {
        const nx = -dir.y * tickHalf;
        const ny = dir.x * tickHalf;
        g.moveTo(at.x - nx, at.y - ny)
          .lineTo(at.x + nx, at.y + ny)
          .stroke({ width: 3.4, color: this.color, alpha: marks.tick.alpha, cap: 'round' });
        // A small chevron beside the tick, into the visible half.
        const cx = at.x + inward.x * 6;
        const cy = at.y + inward.y * 6;
        const px = -inward.y * 5;
        const py = inward.x * 5;
        g.moveTo(cx - inward.x * 5 + px, cy - inward.y * 5 + py)
          .lineTo(cx, cy)
          .lineTo(cx - inward.x * 5 - px, cy - inward.y * 5 - py)
          .stroke({ width: 2, color: PAPER, alpha: marks.tick.alpha, cap: 'round', join: 'round' });
      }
    }
  }
}
