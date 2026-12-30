import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { RenderEnemy } from '../net/interpolate.ts';
import type { EdgeView, MapFile, PlayerId } from '../protocol.gen.ts';
import { symbolScale, type Point } from './camera.ts';
import {
  aim,
  brim,
  cameOutOfFog,
  dissolveAlpha,
  entryMarks,
  FIGURE,
  headLength,
  plateScale,
  heading,
  plateText,
  POINTER_TURN,
  pointerShare,
} from './figureLayout.ts';
import { drawEntry, drawHead, drawPlate } from './figureShapes.ts';
import { borderPermille, borderPoint } from './fogLayout.ts';
import { edgeEnds, edgePoint, LANE_OFFSET, sideways } from './layout.ts';
import { reducedMotion } from './motion.ts';
import { haloText, usePieceFont } from './pieceFont.ts';
import { JUMP_STEP_S, NODE_RADIUS } from './style.ts';
import type { Held } from './linePlace.ts';
import { plateShare, type Box } from './lineWait.ts';
import { edgeReach } from './placeLayout.ts';
import { LaneTurns } from './laneTurn.ts';
import { knownOfFigure } from './rangeLabel.ts';
import { spreadApart, type SpreadItem } from './spread.ts';
import { Token, type EntityKit } from './shapes.ts';

/** Farther than this from the middle of a place no plate can touch its signs, CSS px. */
const PLATE_REACH = 220;

const ORIGIN: Point = { x: 0, y: 0 };
const NOWHERE: ReadonlyMap<string, Held> = new Map();
const NOTHING: ReadonlySet<string> = new Set();
const UNTOLD: readonly EdgeView[] = [];

/** Whether a half of a road is in fog; a road the view says nothing of counts as fogged. */
function hasFog(road: EdgeView | undefined): boolean {
  return road === undefined || road.halves.some((half) => half.detail === 'fog');
}

/** One enemy figure on a half of a road: its container sits on its lane of the road. */
interface Figure {
  /** The road it is drawn on now. */
  edge: number;
  readonly view: Container;
  readonly token: Token;
  readonly head: Graphics;
  /** The length the head is drawn at, CSS px. */
  headLength: number;
  readonly plate: Container;
  readonly plateBack: Graphics;
  readonly plateText: Text;
  /** The width of the plate now, units of the token. */
  plateWidth: number;
  /** It is opaque this far from a border point with fog behind it, world units. */
  readonly reach: number;
  stamp: number;
}

/** A figure that came out of the fog: its sign on the border point. */
interface Entry {
  readonly edge: number;
  readonly half: 0 | 1;
  /** Render tick the figure was first seen at. */
  readonly tick: number;
}

/**
 * The enemy figures of the roads in sight (DEC-33, #354; the look: #1207, ui-style 99): every figure of
 * the frame is a helmet with its number, a range or a "?" in it the whole way, the barbed head of the
 * game's arrows in front of it, aimed from the figure at the node it goes to (`toward_b`, #1158), and,
 * under a group charged in part, a plate with its charges. Where a half of its road is in fog, the figure
 * fades in over `FIGURE.dissolve` units from the border point, so it never pops out of the haze. A
 * figure first seen near such a point came out of the fog there: one ring spreads from the point, and a
 * cut with a hollow barb behind it stays for 2 s. A figure the client drew until now in another way (a
 * line-up of a fight gives it back) goes on as it was, and after a jump of the picture nobody is seen to
 * arrive. Leaving into the fog is the memory ghost of the half (`FogView`), which carries a dashed tick
 * on the same point.
 *
 * Everything is drawn from the frame's `RenderEnemy`: position, direction and level are the server's.
 * By a city the pointer goes: it is gone by the time its tip would run onto the ring of the city it
 * goes to, and comes once its tail is clear of the ring of the one it left, fading over a few px, by
 * distance alone. It also goes before it would turn far from the way of its road (`POINTER_TURN`), so it
 * never lies on a city and never twists to aim at one close by.
 * A new `id` is a new figure; a figure that is gone is destroyed. Pools: the figure objects live as
 * long as the figure, the marks are one Graphics redrawn each frame while there are any.
 */
export class FigureView {
  private readonly figures = new Map<string, Figure>();
  private readonly entries: Entry[] = [];
  private readonly turns = new LaneTurns();
  private readonly marks = new Graphics({ label: 'figure-marks' });
  private readonly style: TextStyle;
  private stamp = 0;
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
    this.style = new TextStyle(haloText(FIGURE.plate.fontSize, 0));
    usePieceFont([this.style]);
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
      // On the point itself a figure is in the half it goes into (`gow_sim.systems.vision`).
      const half = pos < border || (pos === border && !figure.toward_b) ? 0 : 1;
      // Haze to come out of or to go into, whichever half has it: the fade is by the distance alone, so
      // it has no step on the border point (#1207).
      const hazy = hasFog(this.roads[edge]);
      let entry = this.figures.get(figure.id);
      if (entry === undefined) {
        const known = drawn.has(figure.id);
        // One drawn until now is opaque here, wherever that is, and only fades further into the fog.
        const reach = known ? Math.min(FIGURE.dissolve, Math.max(1, distance)) : FIGURE.dissolve;
        entry = this.create(edge, reach);
        this.figures.set(figure.id, entry);
        const out = hazy || hasFog(this.roadsBefore[edge]);
        if (!jumped && !known && out && cameOutOfFog(distance)) {
          this.entries.push({ edge, half, tick });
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
      this.setPlate(entry, plateText(figure));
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
    placed.forEach(({ figure, pointer, city, left, along }, i) => {
      const at = places[i];
      if (at !== undefined) figure.view.position.set(at.x, at.y);
      // From where the figure stands now, not along its road (#1158).
      const dir = aim(figure.view.position, city, along);
      // A held one keeps what its line-up gives it, unless it stands on a city.
      const byCities = this.placeHead(figure, dir, { city, left, along }, cameraScale);
      figure.head.alpha = Math.min(pointer, byCities);
      this.clearSigns(figure, cameraScale);
    });
    for (const [id, figure] of this.figures) {
      if (figure.stamp === stamp) continue;
      figure.view.destroy({ children: true });
      this.figures.delete(id);
    }
    this.turns.sweep(stamp);
    this.drawMarks(tick, tickHz, cameraScale);
  }

  destroy(): void {
    this.marks.destroy();
    for (const figure of this.figures.values()) figure.view.destroy({ children: true });
    this.figures.clear();
    this.style.destroy();
  }

  /**
   * The plate goes before it lies on the figure, the store, the name or a sign of either end of the road
   * (#1136): the number of units is in the helmet all the way (#1207).
   */
  private clearSigns(figure: Figure, cameraScale: number): void {
    const { view, plate, token, edge } = figure;
    if (!plate.visible) return;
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
    if (road !== undefined) {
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
    plate.alpha = share;
  }

  /**
   * Puts the head of `figure` before the brim of its helmet, looking along `dir`; its size is that of the
   * screen, so it needs little room. Returns the share of it left by the cities of the road, the one it
   * goes to (`city`) and the one it `left`; `along`: the way of the road.
   */
  private placeHead(
    figure: Figure,
    dir: Point,
    { city, left, along }: { city: Point; left: Point; along: Point },
    cameraScale: number,
  ): number {
    const { view, token, head } = figure;
    const px = view.scale.x * cameraScale;
    const road = this.map.edges[figure.edge];
    if (road === undefined || px <= 0) return 0;
    const { gap, fade } = FIGURE.head;
    const length = headLength(px);
    if (length !== figure.headLength) {
      figure.headLength = length;
      drawHead(head, length, this.color);
    }
    const k = token.view.scale.x;
    const front = brim((token.width / 2) * k, -token.top * k, token.bottom * k, dir) * px + gap;
    head.scale.set(1 / px);
    head.position.set((dir.x * front) / px, (dir.y * front) / px);
    head.rotation = Math.atan2(dir.y, dir.x);
    // From here on CSS px.
    const ring = (at: Point): number => {
      const id = [road.a, road.b].find((n) => {
        const node = this.map.nodes[n];
        return node?.x === at.x && node.y === at.y;
      });
      const radius = id === undefined ? NODE_RADIUS : this.radiusOf(id);
      return edgeReach(radius, cameraScale) * cameraScale;
    };
    // On the way in by the road left to go: the tip is never nearer to the city than that.
    const toGo = (city.x - view.x) * along.x + (city.y - view.y) * along.y;
    const ahead = toGo * cameraScale - front - length - ring(city);
    const tail = {
      x: view.x * cameraScale + dir.x * front,
      y: view.y * cameraScale + dir.y * front,
    };
    const behind =
      Math.hypot(tail.x - left.x * cameraScale, tail.y - left.y * cameraScale) - ring(left);
    const turn = (Math.acos(Math.min(1, dir.x * along.x + dir.y * along.y)) * 180) / Math.PI;
    return Math.min(
      pointerShare(ahead, fade),
      pointerShare(behind, fade),
      pointerShare(POINTER_TURN.gone - turn, POINTER_TURN.gone - POINTER_TURN.full),
    );
  }

  private create(edge: number, reach: number): Figure {
    const view = new Container({ label: 'enemy-figure', alpha: 0 });
    const token = new Token(this.kit, this.labelResolution);
    token.setLabel(true);
    const head = new Graphics();
    const plate = new Container({ visible: false });
    const plateBack = new Graphics();
    const text = new Text({
      text: '',
      style: this.style,
      resolution: this.labelResolution,
    });
    plate.addChild(plateBack, text);
    plate.position.set(0, FIGURE.plate.drop);
    // The head is drawn first so the token covers its base.
    view.addChild(head, token.view, plate);
    this.layer.addChild(view);
    return {
      edge,
      view,
      token,
      head,
      headLength: 0,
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

  private setPlate(figure: Figure, text: string | null): void {
    figure.plate.visible = text !== null;
    if (text === null || figure.plateText.text === text) return;
    figure.plateText.text = text;
    figure.plateWidth = drawPlate(figure.plateBack, figure.plateText, this.color);
  }

  /** The signs of the figures that came out of the fog in the last 2 s, on their border points. */
  private drawMarks(tick: number, tickHz: number, cameraScale: number): void {
    const g = this.marks;
    // Nothing to draw and nothing drawn: no work every frame.
    if (this.entries.length === 0 && !this.marked) return;
    g.clear();
    this.marked = this.entries.length > 0;
    const reduced = reducedMotion();
    const { tickSeconds } = FIGURE.entry;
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
      // The visible half is the one the figure is in: the barb points into it.
      const inward = heading(ends.a, ends.b, entry.half === 1);
      drawEntry(g, at, inward, entryMarks(age, reduced), this.color, cameraScale);
    }
  }
}
