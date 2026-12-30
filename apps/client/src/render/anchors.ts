/**
 * Where things of the map are on the screen, for HTML drawn over it (the radial menus of a city
 * and a group follow their object while the camera moves). Plain data read when needed, never
 * reactive state: the camera changes every frame.
 */

/** A point in client (page) pixels, and the radius of the circle there (a city, a group token). */
export interface Anchor {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /**
   * How far the thing and the marks on its rim (a city's edge and laurel) reach from
   * the point, page px: what a tag next to it keeps clear of. Absent: `r`.
   */
  readonly reach?: number;
}

/** A box on the page [x0, y0, x1, y1], client px. */
export type ScreenBox = readonly [number, number, number, number];

/** A sign of the map with a line of its own (#1092). */
export interface SignHit {
  /** Which sign of which place: a new key is a new subject. */
  readonly key: string;
  readonly sign: 'warehouse' | 'groundUp' | 'groundDown';
  /** Where it is on the page: its line never covers it. */
  readonly box: ScreenBox;
}

/** A piece of the map that walks a road: an own group, or a figure of the opponent. */
export interface Walker {
  readonly edge: number;
  readonly own: boolean;
  /** It stands before a fight and waits for its turn (#1138). */
  readonly waiting: boolean;
  readonly box: ScreenBox;
}

/** The arrow of a planned order of either side, as a row of boxes along it. */
export interface PlanArrow {
  readonly own: boolean;
  /** The place it points at. */
  readonly target: number;
  readonly boxes: readonly ScreenBox[];
}

/** What the camera does now: whether it shows the whole map by itself, and whether it still moves. */
export interface CameraState {
  readonly fitted: boolean;
  readonly easing: boolean;
}

export interface MapAnchors {
  /** The sign with a line under the page point; `null` or absent: none. */
  signAt?(x: number, y: number): SignHit | null;
  /** The circle of a city; `null`: no such city, or the map is not up yet. */
  node(id: number): Anchor | null;
  /** The token of an own group; `null`: the group is gone or not drawn. */
  group(id: string): Anchor | null;
  /**
   * The line-ups of the fights drawn now (#1077): a hint card never covers one (review 5, P7).
   * Absent: none known.
   */
  fights?(): readonly ScreenBox[];
  /**
   * The signs and the names of all places drawn now: a card's leader never crosses one (#1133).
   * Absent: none known.
   */
  signs?(): readonly ScreenBox[];
  /**
   * The band of the own capital in danger at the edge of the screen (#1089): the signs there stand beside it.
   * Absent: none known.
   */
  capital?(): readonly ScreenBox[];
  /** The signs, the name and the recruits of one place (`signs` by place). */
  signsOf?(node: number): readonly ScreenBox[];
  /** A road as a row of boxes along it, wide enough for what is drawn on it. */
  road?(edge: number): readonly ScreenBox[];
  /** Who walks the roads now, also who waits before a fight. */
  walkers?(): readonly Walker[];
  /** The arrows of the planned orders drawn now. */
  arrows?(): readonly PlanArrow[];
  /** The bonus counter over the target of a planned order; `null`: none. */
  bonus?(): ScreenBox | null;
  camera?(): CameraState;
}

/** What the canvas component says of the things it draws (`GameCanvas.svelte`). */
export interface AnchorSource {
  nodeAnchor(node: number): Anchor | null;
  groupAnchor(group: string): Anchor | null;
  fightBoxes(): ScreenBox[];
  signBoxes(): ScreenBox[];
  capitalBand(): ScreenBox[];
  signAt(x: number, y: number): SignHit | null;
  signsOf(node: number): ScreenBox[];
  roadBoxes(edge: number): ScreenBox[];
  walkers(): Walker[];
  planArrows(): PlanArrow[];
  bonusBox(): ScreenBox | null;
  cameraState(): CameraState;
}

/** The anchors of a canvas that may not be up yet: made once, read when needed. */
export function anchorsOf(canvas: () => AnchorSource | undefined): Required<MapAnchors> {
  return {
    signAt: (x, y) => canvas()?.signAt(x, y) ?? null,
    node: (id) => canvas()?.nodeAnchor(id) ?? null,
    group: (id) => canvas()?.groupAnchor(id) ?? null,
    fights: () => canvas()?.fightBoxes() ?? [],
    signs: () => canvas()?.signBoxes() ?? [],
    capital: () => canvas()?.capitalBand() ?? [],
    signsOf: (node) => canvas()?.signsOf(node) ?? [],
    road: (edge) => canvas()?.roadBoxes(edge) ?? [],
    walkers: () => canvas()?.walkers() ?? [],
    arrows: () => canvas()?.planArrows() ?? [],
    bonus: () => canvas()?.bonusBox() ?? null,
    camera: () => canvas()?.cameraState() ?? { fitted: true, easing: false },
  };
}

export const NO_ANCHORS: MapAnchors = {
  node: () => null,
  group: () => null,
  fights: () => [],
  signs: () => [],
};
