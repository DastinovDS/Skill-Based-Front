/**
 * Keeps a card in its place while it shows (#1092). A card that stands well stays where it is: it
 * moves only when something it must not cover came under it and is still there a moment later. When
 * no spot is free, room is made: while the match waits at the card the camera draws the map away
 * from the lower edge (`room`), and when that does not help either, the card goes to a strip under
 * the map and the view of the map shrinks by it (`dock`). Both stay until no card shows, so the
 * map does not jump from card to card. A card that may wait (a hint of a match) asks for neither:
 * with no spot it has no place and `missed` says so (section 8.1). Plain TypeScript; the component
 * calls `step` every frame.
 */
import { findSpot, type CardScene, type Size } from './cardPlace.ts';
import { covers, targetRect, type Placement } from './leader.ts';

export interface PlacerView {
  /** The card on screen (its sequence number); null: none. */
  readonly card: number | null;
  /** The shapes the card can take, measured: the usual one first, the one of the strip last. */
  shapes(): readonly Size[];
  scene(): CardScene;
  /** The match stands still and the camera shows the whole map: it may make room. */
  readonly mayMove: boolean;
  /** The camera moves by itself now. */
  readonly easing: boolean;
  /** The card never makes room on the map: with no spot it is not placed (a hint of a match). */
  readonly waits?: boolean;
  /** The size of the window: another one places the card anew. */
  readonly page: string;
  /** The upper left corner of a card as wide as the last shape in the strip, px. */
  strip(): Placement;
}

export interface Placed extends Placement {
  readonly w: number;
}

/** How often a standing card is looked at, and how long something must be under it to move it, ms. */
const LOOK_MS = 100;
const STILL_MS = 150;
/** The map follows a change of its room within this time, ms. */
const SETTLE_MS = 120;
/** The spot is looked for once nothing on the page has moved for so long; at most so long is waited, ms. */
const REST_MS = 60;
const WAIT_MS = 600;
/** Kept free round the card in the room or the strip made for it, px. */
export const STRIP_GAP = 10;
/** A card that waits looks for a spot again no sooner than this after finding none, ms. */
const RETRY_MS = 250;

export class CardPlacer {
  /** Where the card stands; null: not placed yet. */
  place: Placed | null = null;
  /** The height the camera keeps free at the lower edge, px. */
  room = 0;
  /** The height of the strip under the map, px; 0: none. */
  dock = 0;
  /** This frame looked for a spot of a card that waits and found none. */
  missed = false;
  #retry = Number.NEGATIVE_INFINITY;
  #card: number | null = null;
  #page = '';
  #size: Size = { w: 0, h: 0 };
  #looked = Number.NEGATIVE_INFINITY;
  /** Since when something lies under the card; null: nothing. */
  #since: number | null = null;
  /** What the page looked like when it last changed, when that was, and since when it is waited for. */
  #seen = '';
  #seenAt = 0;
  #waiting: number | null = null;
  /** The map takes its new room until then. */
  #settled = Number.NEGATIVE_INFINITY;

  /** One frame. */
  step(view: PlacerView, now: number): void {
    this.missed = false;
    if (view.card === null) {
      this.place = null;
      this.#card = null;
      this.#give(0, 0, now);
      return;
    }
    if (view.page !== this.#page) {
      // Another window: everything is looked at anew.
      this.#page = view.page;
      this.#card = null;
      this.#give(0, 0, now);
    }
    if (view.card !== this.#card) {
      this.#card = view.card;
      this.place = null;
      this.#since = null;
    }
    if (this.dock > 0) {
      this.#inStrip(view, now);
      return;
    }
    if (this.place !== null && !this.#disturbed(view, this.place, now)) return;
    // A moving camera is waited for: the spot is looked for where the map comes to rest.
    if (view.easing || now < this.#settled || now < this.#retry) return;
    const scene = view.scene();
    if (!this.#atRest(scene, now)) return;
    this.#since = null;
    const shapes = view.shapes();
    const spot = findSpot(scene, shapes.slice(0, -1));
    const size = spot === null ? undefined : shapes[spot.shape];
    if (spot !== null && size !== undefined) {
      this.#size = size;
      this.place = { x: spot.x, y: spot.y, w: size.w };
    } else if (view.waits === true) {
      this.place = null;
      this.missed = true;
      this.#retry = now + RETRY_MS;
    } else if (view.mayMove && this.room === 0) {
      this.#give((shapes.at(-2)?.h ?? 0) + 2 * STRIP_GAP, 0, now);
    } else {
      this.place = null;
      this.#inStrip(view, now);
    }
  }

  /** Nothing the card minds has moved for a moment (the map after a resize, a sign that comes in). */
  #atRest(scene: CardScene, now: number): boolean {
    const boxes = scene.target === null ? scene.keep : [...scene.keep, targetRect(scene.target)];
    const seen = boxes.map((box) => box.map((v) => Math.round(v / 6)).join()).join('|');
    this.#waiting ??= now;
    if (seen !== this.#seen) {
      this.#seen = seen;
      this.#seenAt = now;
    }
    if (now - this.#seenAt < REST_MS && now - this.#waiting < WAIT_MS) return false;
    this.#waiting = null;
    return true;
  }

  /** Something the card must not cover came under it, and it is still there a moment later. */
  #disturbed(view: PlacerView, place: Placed, now: number): boolean {
    if (now - this.#looked < LOOK_MS) return false;
    this.#looked = now;
    const { area, keep } = view.scene();
    const inside =
      place.x >= area[0] &&
      place.y >= area[1] &&
      place.x + this.#size.w <= area[2] &&
      place.y + this.#size.h <= area[3];
    if (inside && !covers(place, this.#size, keep)) {
      this.#since = null;
      return false;
    }
    this.#since ??= now;
    return now - this.#since >= STILL_MS;
  }

  /** The strip is as high as the card in it; a lower card keeps the strip of the one before it. */
  #inStrip(view: PlacerView, now: number): void {
    if (this.place === null) {
      const size = view.shapes().at(-1);
      if (size === undefined) return;
      this.#size = size;
      const height = Math.ceil(size.h) + 2 * STRIP_GAP;
      if (height > this.dock) this.#give(0, height, now);
    }
    const { x, y } = view.strip();
    this.place = { x, y: y + STRIP_GAP, w: this.#size.w };
  }

  #give(room: number, dock: number, now: number): void {
    if (room === this.room && dock === this.dock) return;
    this.room = room;
    this.dock = dock;
    this.#settled = now + SETTLE_MS;
  }
}
