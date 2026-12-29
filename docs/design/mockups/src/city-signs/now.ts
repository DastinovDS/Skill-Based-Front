/** What the page and the swapped views of this mockup share. */
import type { Drawn, Place, PlaceId } from './places.ts';

export const here: {
  /** The client as it is: nothing of this mockup is drawn. */
  today: boolean;
  look: PlaceId;
  /** What was drawn at every city, for the names under it and for the measurements. */
  drawn: Map<number, Drawn>;
  /** The places as the snapshot has them, for the measurements. */
  places: Map<number, Place>;
  /** How far the edge steps out at the present zoom, css px, by node. */
  steps: Map<number, number>;
  /** Places with a stroke round them now (selected, a target): their signs lie over it. */
  marked: ReadonlySet<number>;
} = { today: true, look: 'now', drawn: new Map(), places: new Map(), steps: new Map(), marked: new Set() };
