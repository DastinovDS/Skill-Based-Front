/** What the swapped views share: the variant drawn now, its stories and what stands on the map. */
import type { ColourIds } from '@client/render/style.ts';
import type { Story } from './story.ts';

/** `T0`: the client as it is; `line`: the line-up. */
export type VariantId = 'T0' | 'line';

/** The ground that belongs to no city: a lake or a river (`look.land`). */
export const WATER = -1;

/**
 * The inside of a helmet without a charge: rules of the player's colour on a dark ground. `ground` and
 * `rule` are shares of the player's colour in the dark plate (0 the plate, 1 the full colour).
 */
export interface Hatch {
  readonly ground: number;
  readonly rule: number;
  /** Units of the drawing (a small helmet is 19 wide, 1.08 css px a unit at the normal zoom). */
  readonly width: number;
  readonly pitch: number;
}

/** How a helmet shows that its charge is gone (`views/bakedShapes.ts`); `client`: the client as it is. */
export type PieceLook = 'thin' | 'soft' | 'broad' | 'light' | 'dark' | 'client';

export const HATCHES: Partial<Record<PieceLook, Hatch>> = {
  thin: { ground: 0, rule: 0.6, width: 1, pitch: 4 },
  soft: { ground: 0.2, rule: 0.45, width: 1.4, pitch: 4 },
  broad: { ground: 0.08, rule: 0.6, width: 2, pitch: 5 },
  light: { ground: 0.4, rule: 0.7, width: 1.5, pitch: 4 },
};

/** A box on the screen, css px of the map (world units times the zoom). */
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Under this zoom (css px a world unit) a fight is two helmets with their numbers, as today. */
export const LINE_ZOOM = 0.75;

export interface NodeNow {
  readonly has_barracks: boolean | null;
  readonly factory: boolean;
  readonly owner: 0 | 1 | null;
  readonly building: { readonly owed: number; readonly done_tick: number | null } | null;
  readonly factory_build: { readonly owed: number; readonly done_tick: number | null } | null;
}

export const look: {
  variant: VariantId;
  piece: PieceLook;
  /** The colours of both players; `null`: the client's usual pair. */
  colours: ColourIds | null;
  /** The helmet that is being drawn has no charge at all. */
  spent: boolean;
  /** The nodes of the snapshot shown now, buildings included (the client's own icons are gated off). */
  nodes: readonly NodeNow[];
  stories: readonly Story[];
  /** The server tick of the first snapshot of the film. */
  zero: number;
  /** The render tick from the start of the film. */
  tick: number;
  /** The real time of this frame, ms (what the client eases by the clock). */
  ms: number;
  /** Whose land a point of the map is (world units), `WATER`, or `null` outside the map. */
  land: (x: number, y: number) => number | null;
  zoom: number;
  /** The names on the map with the buildings beside them, by node. */
  names: Map<number, Box>;
  /** The angle of the line-up at a city that fights, by node: the signs of the city keep to the other side. */
  axes: Map<number, number>;
  /** The last stretch of the opponent's plans (world units). */
  threats: { x: number; y: number }[];
  /** A city that has just changed hands on the picture keeps its last buildings until then. */
} = { variant: 'T0', piece: 'dark', colours: null, spent: false, nodes: [], stories: [], zero: 0, tick: 0, ms: 0, land: () => null, zoom: 1, names: new Map(), axes: new Map(), threats: [] };

export const lined = (): boolean => look.variant !== 'T0' && look.zoom >= LINE_ZOOM;

/** The stories on the picture now. */
export const onNow = (): Story[] =>
  lined() ? look.stories.filter((s) => look.tick >= s.start && look.tick < s.over) : [];
