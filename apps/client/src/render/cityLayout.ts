/**
 * Geometry of a city (ui-style.md 9.4): its radius by capacity, the circle its edge is drawn on.
 *
 * Pure functions, no PixiJS and no DOM. The capacity comes from the snapshot; nothing is inferred
 * here.
 */
import { EDGE_GAP, HELMET_CLEAR } from './style.ts';

/**
 * City radius by capacity class: up to 2, 3-4, 5-6, 7 and more. A province is a small ring of its
 * own radius, whatever its capacity (DEC-23, C1): `PROVINCE.radius`.
 */
export function cityRadius(capacity: number): number {
  if (capacity <= 2) return 11;
  if (capacity <= 4) return 14;
  if (capacity <= 6) return 17;
  return 20;
}

/** Radius of the edge of a place on the map; far out it steps further (`placeLayout.edgeReach`). */
export function ringRadius(radius: number): number {
  return radius + EDGE_GAP;
}

/**
 * How far the helmet of a unit icon may reach from its middle in a node of body `radius` (#940): to
 * the inner side of the edge, which stays whole.
 */
export function fitReach(radius: number): number {
  return ringRadius(radius) - HELMET_CLEAR;
}

/**
 * Whether a city shows the barracks (DEC-26): only when the city development is on and the
 * snapshot says the city has one. Own cities and enemy cities next to an own node (DEC-31, the
 * server decides) carry `has_barracks`; it is `null` for the other foreign cities (AGENTS.md 4.4),
 * so the mark goes away with the neighbourhood and nothing is guessed.
 */
export function showsBarracks(hasBarracks: boolean | null, cityDevelopment: boolean): boolean {
  return cityDevelopment && hasBarracks === true;
}
