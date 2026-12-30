import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { MapFile } from '../protocol.gen.ts';
import { FONT, ENGRAVED } from '../theme/tokens.ts';
import type { SpriteCache } from './bake.ts';
import type { Point } from './camera.ts';
import { ringRadius } from './cityLayout.ts';
import { laurelAt } from './placeLayout.ts';
import {
  COMPASS,
  compassGlow,
  compassTurn,
  focusDim,
  areaFlash,
  type CoachMarks,
} from './coachMarks.ts';
import { compassGlowSpec, compassPointsSpec, compassRingSpec } from './compassShapes.ts';
import type { MapLayers } from './layers.ts';
import { reducedMotion } from './motion.ts';
import { CASING, STORE } from './style.ts';

/** A box in world units. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * What the marks read from the map as it is drawn now (review 4: the elements of P3, the terrain
 * areas of P4); each `null` when that element is not drawn.
 */
export interface CoachGeometry {
  /** Where the own group standing in `node` is drawn this frame. */
  groupAt(node: number): Point | null;
  /** The figure at the foot of `node` ("5/8"). */
  figureBox(node: number): Box | null;
  /** The warehouse row under `node`: the centres of its first and last charge, half a charge. */
  warehouseRow(node: number): { x0: number; x1: number; y: number; half: number } | null;
  /** The count under the group in `node` (an enemy's range, "1-2"). */
  countBox(node: number): Box | null;
  /** Where the enemy figure on a road that touches `node` is drawn this frame (#1054). */
  enemyNear?(node: number): Point | null;
  /** The area of `node` (its cell of the territory). */
  cell(node: number): readonly Point[] | null;
  /** Where the charges moving on the road between `a` and `b` (either way) are drawn this frame. */
  charges(a: number, b: number): readonly Point[];
  /** The bonus counter over the target of a planned order. */
  bonusBox?(): Box | null;
  /** The line-ups of the fights drawn now, world units: a terrain's label keeps off them (P7). */
  fights(): readonly Box[];
}

/** One Compass mark: the glow, the rings and the points, each a baked sprite. */
interface Compass {
  readonly root: Container;
  readonly glow: ReturnType<SpriteCache['sprite']>;
  readonly ring: ReturnType<SpriteCache['sprite']>;
  readonly points: ReturnType<SpriteCache['sprite']>;
}

const INK = ENGRAVED.ink;

/** A key no drawing has: the part is drawn again on the next frame. */
const STALE = '\u0000';

/** Rounded to a half unit: a key that changes only when a shape moves visibly. */
const halfUnit = (v: number): string => String(Math.round(v * 2) / 2);

/** An edge of an area, the same whichever way it is walked. */
function edgeKey(a: Point, b: Point): string {
  const p = `${halfUnit(a.x)},${halfUnit(a.y)}`;
  const q = `${halfUnit(b.x)},${halfUnit(b.y)}`;
  return p < q ? `${p}-${q}` : `${q}-${p}`;
}

/**
 * The goal marks of a tutorial card on the map (`docs/design/tutorial.md`, sections 7.7 and 8,
 * "Compass"), in the effects layer: a place, the own group standing in one, the laurel of a city's points (a
 * double ring whose four points turn once), a road of a first-match hint (two rails and a
 * chevron). Review 4 (#1047) adds the element a card names, lit itself rather than ringed (P3: the
 * figure of a place's room, the warehouse row, the count under a group), the areas of the terrains it
 * speaks of with their labels (P4), and the focus phase (P5): the map dimmed but for the
 * places and rows that make and carry charges. Review 5 (#1053): a chapter's road lights the
 * charges moving on it, each one, rather than the road (P8), and a card that names a warehouse row
 * dims the map round it as a focus phase does. #1092: the way of an order is ruled like the road of
 * a hint; the warning of a place and the bonus counter are lit like the other elements. The Compass parts are baked sprites,
 * one texture per radius (`AGENTS.md` 7.2); the rest is redrawn only when its shape changes. The
 * motion stops by itself and "less motion" holds it still.
 */
export class CoachMarkView {
  private readonly root = new Container({ label: 'coach-marks' });
  private readonly roads = new Graphics({ label: 'coach-roads' });
  /** The charges moving on the marked roads (P8): a glow and an ivory ring round each. */
  private readonly chargeRings = new Graphics({ label: 'coach-charges' });
  private readonly areaLabels = new Container({ label: 'coach-area-labels' });
  /** The areas of the terrains (P4): a wash for each, which flashes, and one outline. */
  private readonly areaWashes = new Container({ label: 'coach-area-washes' });
  private readonly areaLine = new Graphics({ label: 'coach-area-line' });
  /** The elements a card names (P3): their glow, then their rims. */
  private readonly elementGlow = new Graphics({ label: 'coach-element-glow' });
  private readonly elementInk = new Graphics({ label: 'coach-element-ink' });
  /** A focus phase (P5): the map dimmed but for the places it lights (`focusHoles`). */
  private readonly focusShade = new Graphics({ label: 'coach-focus-dim' });
  private readonly focusHoles = new Graphics({ label: 'coach-focus-holes' });
  private readonly focusRims = new Graphics({ label: 'coach-focus-rims' });
  /**
   * The Compasses lie under the names, the pieces and the signs of the places: a ring goes round a
   * city through the place of its figure and of its name, and both stay whole over it (#1107, #1092).
   */
  private readonly compassRoot = new Container({ label: 'coach-compasses' });
  private readonly compasses: Compass[] = [];
  private readonly labels: Text[] = [];
  private readonly labelStyle: TextStyle;
  private marks: CoachMarks | null = null;
  private cameraScale = 1;
  private roadKey = '';
  private labelKey = '';
  private areaKey = '';
  private elementKey = '';
  private focusKey = '';

  constructor(
    private readonly map: MapFile,
    layers: MapLayers,
    private readonly radiusOf: (node: number) => number,
    private readonly sprites: SpriteCache,
  ) {
    this.labelStyle = new TextStyle({
      fontFamily: FONT.display,
      fontSize: 10.5,
      fontWeight: '500',
      letterSpacing: 2,
      fill: ENGRAVED.ink,
      stroke: { color: CASING, width: 3.5, join: 'round' },
    });
    this.focusShade.setMask({ mask: this.focusHoles, inverse: true });
    this.root.addChild(
      this.focusHoles,
      this.focusShade,
      this.focusRims,
      this.areaWashes,
      this.areaLine,
      this.areaLabels,
      this.roads,
      this.chargeRings,
      this.elementGlow,
      this.elementInk,
    );
    layers.layer.groups.addChildAt(this.compassRoot, 0);
    layers.layer.effects.addChild(this.root);
  }

  setLabelResolution(resolution: number): void {
    for (const label of this.labels) label.resolution = resolution;
  }

  /** The camera scale: the laurel a mark goes round keeps a least size on the screen. */
  setCameraScale(scale: number): void {
    if (scale > 0) this.cameraScale = scale;
  }

  /**
   * The marks of the card now (`null`: none, a normal match) and what they read from the map as
   * it is drawn this frame; `nowMs` is `performance.now()`.
   */
  update(marks: CoachMarks | null, map: CoachGeometry, nowMs: number): void {
    if (marks !== this.marks) {
      // Another card: every part is drawn again, even one that is now empty.
      this.marks = marks;
      this.roadKey = STALE;
      this.labelKey = STALE;
      this.areaKey = STALE;
      this.elementKey = STALE;
      this.focusKey = STALE;
    }
    if (marks === null) {
      this.root.visible = false;
      this.compassRoot.visible = false;
      return;
    }
    this.root.visible = true;
    this.compassRoot.visible = true;
    const reduced = reducedMotion();
    const age = nowMs - marks.since;
    const turn = compassTurn(age, reduced);
    const glow = compassGlow(age, reduced);
    let used = 0;
    const place = (at: Point, inner: number): void => {
      const mark = this.compass(used++);
      mark.root.visible = true;
      mark.root.position.set(at.x, at.y);
      mark.glow.set(compassGlowSpec(inner));
      mark.ring.set(compassRingSpec(inner));
      mark.points.set(compassPointsSpec(inner));
      mark.glow.alpha = glow;
      mark.points.rotation = turn;
    };
    // A focus phase lights its places through the dimmed map: no Compass there (P5).
    if (!marks.focus) {
      for (const { id, ring } of marks.nodes) {
        const node = this.map.nodes[id];
        if (node === undefined) continue;
        place(node, ringRadius(this.radiusOf(id)) + COMPASS.gap + (ring ? COMPASS.wide : 0));
      }
      // The own group standing in a place: the ring of the place, centred on its helmet.
      for (const id of marks.groupsAt) {
        const at = map.groupAt(id);
        if (at !== null) place(at, ringRadius(this.radiusOf(id)) + COMPASS.gap);
      }
      // An enemy figure on a road into a place: a Compass of its own, following it (#1054).
      for (const id of marks.enemies ?? []) {
        const at = map.enemyNear?.(id) ?? null;
        if (at !== null) place(at, COMPASS.figure);
      }
      for (const id of marks.vpBadges) {
        const node = this.map.nodes[id];
        if (node === undefined) continue;
        // The laurel keeps a least size on the screen, so the mark takes its place and size at this zoom.
        const zoom = this.cameraScale;
        const v = laurelAt(this.radiusOf(id), zoom);
        place(
          { x: node.x + v.x / zoom, y: node.y + v.y / zoom },
          Math.max(COMPASS.badge, Math.ceil(v.size / zoom) + COMPASS.badgeClear),
        );
      }
    }
    for (let i = used; i < this.compasses.length; i++) {
      const mark = this.compasses[i];
      if (mark !== undefined) mark.root.visible = false;
    }
    this.roads.visible = !marks.focus;
    if (!marks.focus) this.drawRoads(marks, age, reduced);
    const charges = marks.charges.flatMap(([a, b]) => map.charges(a, b));
    this.drawCharges(charges, glow);
    this.drawAreas(marks, map, age, reduced);
    this.drawElements(marks, map, glow);
    this.drawFocus(marks, map, charges, age, reduced);
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.compassRoot.destroy({ children: true });
    this.compasses.length = 0;
    this.labels.length = 0;
  }

  private compass(index: number): Compass {
    const existing = this.compasses[index];
    if (existing !== undefined) return existing;
    const root = new Container({ label: 'coach-compass' });
    const glow = root.addChild(this.sprites.sprite());
    const ring = root.addChild(this.sprites.sprite());
    const points = root.addChild(this.sprites.sprite());
    this.compassRoot.addChild(root);
    const made = { root, glow, ring, points };
    this.compasses.push(made);
    return made;
  }

  /** The road marks: two ivory rails on a casing either side of the road and a chevron at its middle. */
  private drawRoads(marks: CoachMarks, age: number, reduced: boolean): void {
    const g = this.roads;
    const key = marks.roads.map(([a, b]) => `${String(a)}-${String(b)}`).join(',');
    if (key !== this.roadKey) {
      this.roadKey = key;
      g.clear();
      for (const [a, b] of marks.roads) {
        const p = this.map.nodes[a];
        const q = this.map.nodes[b];
        if (p === undefined || q === undefined) continue;
        const angle = Math.atan2(q.y - p.y, q.x - p.x);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        // The rails stop clear of both places' rings.
        const from = ringRadius(this.radiusOf(a)) + 6;
        const to = Math.hypot(q.x - p.x, q.y - p.y) - ringRadius(this.radiusOf(b)) - 6;
        if (to <= from) continue;
        for (const side of [1, -1]) {
          const ox = -uy * COMPASS.rail * side;
          const oy = ux * COMPASS.rail * side;
          const x0 = p.x + ux * from + ox;
          const y0 = p.y + uy * from + oy;
          const x1 = p.x + ux * to + ox;
          const y1 = p.y + uy * to + oy;
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 3.2, color: CASING, cap: 'round' });
          g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 1.3, color: INK, cap: 'round' });
        }
        // The chevron points from the first place to the second.
        const mx = (p.x + q.x) / 2;
        const my = (p.y + q.y) / 2;
        const tip = { x: mx + ux * 4, y: my + uy * 4 };
        const wing = (s: number): Point => ({
          x: tip.x - ux * 8 - uy * 8 * s,
          y: tip.y - uy * 8 + ux * 8 * s,
        });
        const left = wing(1);
        const right = wing(-1);
        for (const [width, color] of [
          [4, CASING],
          [1.6, INK],
        ] as const) {
          g.moveTo(left.x, left.y)
            .lineTo(tip.x, tip.y)
            .lineTo(right.x, right.y)
            .stroke({ width, color, cap: 'round', join: 'round' });
        }
      }
    }
    // The rails breathe with the glow of the rings, then rest.
    g.alpha = reduced ? 1 : 0.7 + 0.3 * ((compassGlow(age, false) - 0.25) / 0.6);
  }

  /**
   * The charges moving on the marked roads (P8), each one lit where it is drawn this frame: a soft
   * glow and a thin ivory ring on a casing. Redrawn every frame (they move; a few circles).
   */
  private drawCharges(charges: readonly Point[], glow: number): void {
    const g = this.chargeRings.clear();
    const { ring } = COMPASS.charge;
    for (const at of charges) {
      for (let i = 0; i < 5; i++) {
        g.circle(at.x, at.y, ring + 1.5 + i * 1.4).stroke({
          width: 1.4,
          color: INK,
          alpha: 0.3 * glow * (1 - i / 5),
        });
      }
      g.circle(at.x, at.y, ring).stroke({ width: 3.2, color: CASING });
      g.circle(at.x, at.y, ring).stroke({ width: 1.3, color: INK });
    }
  }

  /**
   * The terrains a card speaks of (I.7, P4): the area of each is outlined and its places are named;
   * the areas flash one after another once, in the order of the text.
   */
  private drawAreas(marks: CoachMarks, map: CoachGeometry, age: number, reduced: boolean): void {
    const areas = marks.areas ?? [];
    const fights = map.fights();
    const key = [
      ...areas.map((t) => `${t.label}:${t.nodes.join('.')}`),
      ...fights.map((a) => `${halfUnit(a.x)},${halfUnit(a.y)},${halfUnit(a.w)}`),
    ].join('|');
    if (key !== this.labelKey) {
      this.labelKey = key;
      const named = areas.flatMap((area) => area.nodes.map((id) => ({ id, label: area.label })));
      let used = 0;
      for (const { id, label: text } of named) {
        const node = this.map.nodes[id];
        if (node === undefined) continue;
        const label = this.label(used);
        label.text = text.toUpperCase();
        // Over the ring of the place, or over its Compass when the card marks it too.
        const compass = marks.nodes.find((n) => n.id === id);
        const lift =
          compass === undefined
            ? 12
            : COMPASS.gap +
              COMPASS.step +
              COMPASS.point.length +
              (compass.ring ? COMPASS.wide : 0) +
              10;
        const at = { x: node.x, y: node.y - ringRadius(this.radiusOf(id)) - lift };
        // The label hangs over its anchor (anchor at its foot): none in the line-up of a fight (P7).
        const half = label.width / 2 + 4;
        const high = label.height + 4;
        label.visible = !fights.some(
          (a) =>
            at.x + half > a.x &&
            at.x - half < a.x + a.w &&
            at.y + 4 > a.y &&
            at.y - high < a.y + a.h,
        );
        label.position.set(at.x, at.y);
        used++;
      }
      for (const label of this.labels.slice(used)) label.visible = false;
    }
    const areaKey = areas.map((area) => area.nodes.join('.')).join('|');
    if (areaKey !== this.areaKey) {
      this.areaKey = areaKey;
      for (const old of this.areaWashes.removeChildren()) old.destroy();
      this.areaLine.clear();
      for (const area of areas) this.drawArea(area.nodes, map);
    }
    this.areaWashes.children.forEach((wash, i) => {
      wash.alpha = 0.3 * areaFlash(age, i, reduced);
    });
    this.areaLine.alpha = 0.75;
  }

  /**
   * The areas of `nodes` as one region: an ivory wash over each and an engraved outline along the
   * edges no two of them share (the border between two areas of one terrain is not drawn).
   */
  private drawArea(nodes: readonly number[], map: CoachGeometry): void {
    const cells = nodes.flatMap((n) => {
      const cell = map.cell(n);
      return cell === null || cell.length < 3 ? [] : [cell];
    });
    const shared = new Map<string, number>();
    for (const cell of cells) {
      cell.forEach((a, i) => {
        const k = edgeKey(a, cell[(i + 1) % cell.length] as Point);
        shared.set(k, (shared.get(k) ?? 0) + 1);
      });
    }
    const wash = this.areaWashes.addChild(new Graphics());
    for (const cell of cells) wash.poly(cell.flatMap((p) => [p.x, p.y])).fill(INK);
    for (const [width, color] of [
      [4.2, CASING],
      [1.6, INK],
    ] as const) {
      for (const cell of cells) {
        cell.forEach((a, i) => {
          const b = cell[(i + 1) % cell.length] as Point;
          if ((shared.get(edgeKey(a, b)) ?? 0) > 1) return;
          this.areaLine.moveTo(a.x, a.y).lineTo(b.x, b.y);
        });
      }
      this.areaLine.stroke({ width, color, cap: 'round', join: 'round' });
    }
  }

  /**
   * The elements a card names, lit themselves (P3): the figure of a place's room, the warehouse
   * row and the count under a group in an engraved capsule with a lozenge at each end; a soft glow behind them breathes with the Compass. Nothing covers them.
   */
  private drawElements(marks: CoachMarks, map: CoachGeometry, glow: number): void {
    const capsules: Box[] = [];
    const { pad } = COMPASS.element;
    if (!marks.focus) {
      const boxes = [
        ...marks.capacities.map((id) => map.figureBox(id)),
        ...marks.counts.map((id) => map.countBox(id)),
        ...(marks.warnings ?? []).map((id) => this.warningBox(id, map)),
        marks.bonus === true ? (map.bonusBox?.() ?? null) : null,
      ];
      capsules.push(...this.rowBoxes(marks, map));
      for (const box of boxes) {
        if (box === null) continue;
        capsules.push({ x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad });
      }
    }
    const key = capsules
      .map((c) => `${halfUnit(c.x)},${halfUnit(c.y)},${halfUnit(c.w)},${halfUnit(c.h)}`)
      .join('|');
    if (key !== this.elementKey) {
      this.elementKey = key;
      const g = this.elementGlow.clear();
      const ink = this.elementInk.clear();
      for (const c of capsules) {
        const r = Math.min(c.h / 2, 6);
        for (let i = 0; i < 6; i++) {
          const s = 1.5 + i * 1.3;
          g.roundRect(c.x - s, c.y - s, c.w + 2 * s, c.h + 2 * s, r + s).stroke({
            width: 1.4,
            color: INK,
            alpha: 0.22 * (1 - i / 6),
          });
        }
        ink.roundRect(c.x, c.y, c.w, c.h, r).stroke({ width: 3.6, color: CASING });
        ink.roundRect(c.x, c.y, c.w, c.h, r).stroke({ width: 1.6, color: INK });
        // A lozenge at each end, as the corners of the HUD outline.
        const y = c.y + c.h / 2;
        for (const x of [c.x, c.x + c.w]) {
          ink
            .poly([x, y - 3.6, x + 3.6, y, x, y + 3.6, x - 3.6, y])
            .fill(INK)
            .stroke({ width: 1.1, color: CASING, join: 'round' });
        }
      }
    }
    this.elementGlow.alpha = glow;
  }

  /**
   * A focus phase (P5): the map goes dark but for the places and warehouse rows it lights and the
   * charges moving on its roads (P8), each lit place with a faint ivory rim. A card that names a
   * warehouse row (II.3) dims the map the same way round the row and its place. It fades in.
   */
  private drawFocus(
    marks: CoachMarks,
    map: CoachGeometry,
    charges: readonly Point[],
    age: number,
    reduced: boolean,
  ): void {
    const rows = marks.focus ? [] : this.rowBoxes(marks, map);
    const on = marks.focus || rows.length > 0;
    this.focusShade.visible = on;
    this.focusRims.visible = on;
    if (!on) return;
    const { pad } = COMPASS.focus;
    const key = [
      marks.focus ? 'f' : 'c',
      marks.nodes.map((n) => n.id).join('.'),
      marks.focus
        ? marks.warehouses.map((id) => {
            const row = map.warehouseRow(id);
            return row === null ? '' : `${halfUnit(row.x0)},${halfUnit(row.x1)}`;
          })
        : rows.map((c) => `${halfUnit(c.x)},${halfUnit(c.y)},${halfUnit(c.w)}`),
      charges.map((p) => `${halfUnit(p.x)},${halfUnit(p.y)}`).join(';'),
    ].join('|');
    if (key !== this.focusKey) {
      this.focusKey = key;
      const { width, height } = this.map.meta;
      this.focusShade.clear().rect(0, 0, width, height).fill(CASING);
      const holes = this.focusHoles.clear();
      const rims = this.focusRims.clear();
      if (marks.focus) {
        const places = new Set<number>([...marks.nodes.map((n) => n.id), ...marks.warehouses]);
        for (const id of places) {
          const node = this.map.nodes[id];
          if (node === undefined) continue;
          const r = ringRadius(this.radiusOf(id)) + pad;
          holes.circle(node.x, node.y, r).fill(0xffffff);
          rims.circle(node.x, node.y, r).stroke({ width: 3, color: CASING, alpha: 0.6 });
          rims.circle(node.x, node.y, r).stroke({ width: 1.1, color: INK, alpha: 0.7 });
        }
        for (const at of charges) holes.circle(at.x, at.y, COMPASS.charge.hole).fill(0xffffff);
      } else {
        // The row, a little wider than its capsule (the rim of `drawElements` lies on it).
        const grow = COMPASS.element.glow;
        for (const c of rows) {
          holes
            .roundRect(c.x - grow, c.y - grow, c.w + 2 * grow, c.h + 2 * grow, c.h / 2 + grow)
            .fill(0xffffff);
        }
        // The units above the row take the charges: their place stays lit too.
        for (const id of marks.warehouses) {
          const node = this.map.nodes[id];
          if (node !== undefined)
            holes.circle(node.x, node.y, this.radiusOf(id) + pad / 2).fill(0xffffff);
        }
      }
    }
    const dim = focusDim(age, reduced);
    this.focusShade.alpha = dim;
    this.focusRims.alpha = dim / COMPASS.focus.dim;
  }

  /** The first charge of the warehouse row of `id`, where the warning of an empty one stands. */
  private warningBox(id: number, map: CoachGeometry): Box | null {
    const row = map.warehouseRow(id);
    if (row === null) return null;
    const reach = row.half * (1 + STORE.casing / STORE.least);
    return { x: row.x0 - reach, y: row.y - reach, w: 2 * reach, h: 2 * reach };
  }

  /** The capsules of the warehouse rows the card names (P3), world units. */
  private rowBoxes(marks: CoachMarks, map: CoachGeometry): Box[] {
    const { pad } = COMPASS.element;
    const out: Box[] = [];
    for (const id of marks.warehouses) {
      const row = map.warehouseRow(id);
      if (row === null) continue;
      const reach = row.half * (1 + STORE.casing / STORE.least) + pad;
      out.push({
        x: row.x0 - reach,
        y: row.y - reach,
        w: row.x1 - row.x0 + 2 * reach,
        h: 2 * reach,
      });
    }
    return out;
  }

  private label(index: number): Text {
    const existing = this.labels[index];
    if (existing !== undefined) {
      existing.visible = true;
      return existing;
    }
    const label = this.areaLabels.addChild(
      new Text({ text: '', style: this.labelStyle, anchor: { x: 0.5, y: 1 } }),
    );
    this.labels.push(label);
    return label;
  }
}
