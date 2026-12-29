/** What the page can show: a stretch of a film and where to look. */
export interface Moment {
  readonly id: string;
  readonly name: string;
  /** `<map>.<film>` of `record.py`. */
  readonly film: string;
  /** The middle of the view, world units. */
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly to: number;
  /** The tick a page opened at the moment rests on. */
  readonly still: number;
  /** A city menu stands open over this place. */
  readonly menu?: { readonly x: number; readonly y: number };
}

const RIGHT = { film: 'ridge.story', x: 900, y: 600 };
const WAR = { film: 'ridge.war', x: 900, y: 600, from: 0, to: 419 };
export const MOMENTS: readonly Moment[] = [
  { id: 'story', name: 'One city, the whole story', ...RIGHT, from: 0, to: 350, still: 60 },
  { id: 'coming', name: 'They are coming', ...RIGHT, from: 6, to: 175, still: 60 },
  { id: 'fight', name: 'A fight', ...RIGHT, from: 172, to: 278, still: 220 },
  { id: 'taken', name: 'Taken', ...RIGHT, from: 270, to: 348, still: 300 },
  { id: 'war', name: 'Everywhere at once', ...WAR, still: 212 },
  { id: 'menu', name: 'A city menu open', ...WAR, x: 720, y: 850, menu: { x: 1246, y: 888 }, still: 300 },
];
