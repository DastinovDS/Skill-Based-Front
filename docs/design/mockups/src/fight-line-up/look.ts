/** What the swapped views share: the variant drawn now, its stories and what stands on the map. */
import type { Story } from './story.ts';

export type VariantId = 'T0' | 'A' | 'B' | 'C' | 'D';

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
  /** The nodes of the snapshot shown now, buildings included (the client's own icons are gated off). */
  nodes: readonly NodeNow[];
  stories: readonly Story[];
  /** The server tick of the first snapshot of the film. */
  zero: number;
  /** The render tick from the start of the film. */
  tick: number;
  zoom: number;
  /** The names on the map with the buildings beside them, by node. */
  names: Map<number, Box>;
  /** The last stretch of the opponent's plans (world units). */
  threats: { x: number; y: number }[];
  /** A city that has just changed hands on the picture keeps its last buildings until then. */
} = { variant: 'T0', nodes: [], stories: [], zero: 0, tick: 0, zoom: 1, names: new Map(), threats: [] };

export const lined = (): boolean => look.variant !== 'T0' && look.zoom >= LINE_ZOOM;

/** The stories on the picture now. */
export const onNow = (): Story[] =>
  lined() ? look.stories.filter((s) => look.tick >= s.start && look.tick < s.over) : [];
