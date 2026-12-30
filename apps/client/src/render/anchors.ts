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
}

export const NO_ANCHORS: MapAnchors = {
  node: () => null,
  group: () => null,
  fights: () => [],
  signs: () => [],
};
