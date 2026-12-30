/**
 * Where the things on the map are while a card of a chapter or a hint may show, on the page (client
 * px): the hook of the end-to-end check that no card covers them (#1092, `e2e/tests/cards.spec.ts`).
 */
import type { ScreenBox } from '../render/anchors.ts';

export interface CardRects {
  /** The middle of a place: where a click on it goes. */
  middle(node: number): { x: number; y: number } | null;
  /** A place with `mark` px round it, its signs, its name, its recruits. */
  place(node: number, mark?: number): ScreenBox[];
  /** The road between two places, end to end. */
  road(a: number, b: number): ScreenBox[];
  /** The figures of the opponent on the roads at a place. */
  enemies(node: number): ScreenBox[];
  /** The arrows of the planned orders at a place. */
  arrows(node: number): ScreenBox[];
  /** The fights with everyone who waits before one. */
  fights(): ScreenBox[];
  bonus(): ScreenBox[];
  /** The band of the own capital in danger at the edge of the screen. */
  band(): ScreenBox[];
}

declare global {
  interface Window {
    /** Set only while a chapter or a match with hints is on screen. */
    cardRects?: CardRects;
  }
}
