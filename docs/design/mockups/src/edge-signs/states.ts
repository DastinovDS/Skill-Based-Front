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
  /** The camera goes there and back while the moment plays, world units. */
  readonly way?: { readonly x: number; readonly y: number };
  readonly phone?: boolean;
  /** It opens on its still and waits. */
  readonly rests?: boolean;
}

const WAR = { film: 'ridge.war', x: 900, y: 600, from: 0, to: 419 };
const FLOOD = { film: 'ridge.flood', from: 20, to: 350 };
export const MOMENTS: readonly Moment[] = [
  { id: 'story', name: 'One city', film: 'ridge.story', x: 900, y: 600, from: 0, to: 350, still: 60 },
  { id: 'far', name: 'Two far apart', ...WAR, x: 780, y: 560, from: 62, to: 292, still: 100 },
  { id: 'near', name: 'Two close together', ...FLOOD, x: 980, y: 640, still: 220 },
  { id: 'beside', name: 'A fight beside a plan', ...WAR, x: 300, y: 700, from: 100, to: 250, still: 170 },
  { id: 'many', name: 'Many on one side', ...FLOOD, x: 700, y: 500, still: 220 },
  { id: 'pan', name: 'The camera moves', ...FLOOD, x: 500, y: 560, from: 108, to: 208, way: { x: 900, y: 640 }, still: 158 },
  { id: 'war', name: 'All sides at once', ...WAR, still: 212, rests: true },
  { id: 'phone', name: 'On a phone', ...WAR, x: 900, y: 600, from: 62, to: 292, still: 212, phone: true },
  { id: 'menu', name: 'City menu open', ...WAR, x: 720, y: 850, menu: { x: 1246, y: 888 }, still: 300, rests: true },
];
