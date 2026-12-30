/**
 * The place of a card for a component (#1092): the chapter card and the hint card stand by the same
 * rule. `frame` is called once a frame; the component draws `place` and `leader`.
 */
import { settings } from '../app/settingsState.svelte.ts';
import type { MapFile } from '../protocol.gen.ts';
import type { MapAnchors } from '../render/anchors.ts';
import type { Size } from './cardPlace.ts';
import { CardPlacer, type Placed } from './cardPlacer.ts';
import { cardArea, cardScene, MapRects } from './cardScene.ts';
import { leaderLine, type Placement, type Rect, type Target } from './leader.ts';

/**
 * The widths the card can take, px at the interface scale 100 %: the usual one, a narrow one, two wide
 * ones. The places and sizes the placer works with are px of the page.
 */
const WIDTHS = [340, 268, 460, 620] as const;
/** The widest card in the strip under the map, px at 100 %, and what the window keeps beside it. */
const STRIP = { most: 880, side: 16 } as const;

/** The room a card asks of the map, px (`CardPlacer`). */
export interface CardRoom {
  readonly room: number;
  readonly dock: number;
}
export const NO_ROOM: CardRoom = { room: 0, dock: 0 };

/** What the card on screen is about now. */
export interface CardAbout {
  readonly seq: number;
  readonly target: Target | null;
  /** What it names and marks, client px. */
  named(rects: MapRects, area: Rect): Rect[];
  /** What the next clicks will open. */
  ahead?(rects: MapRects, area: Rect): Rect[];
  /** The match stands still at the card. */
  readonly paused: boolean;
  /** The card waits for a spot and never makes room on the map (a hint of a match). */
  readonly waits?: boolean;
}

export class CardPlace {
  /** Where the card of `#seq` stands; another card has no place before its own first frame. */
  #place = $state.raw<Placed | null>(null);
  #seq = $state(-1);
  leader = $state.raw<{ readonly from: Placement; readonly to: Placement } | null>(null);
  /** The strip under the map holds the card. */
  docked = $state(false);
  readonly #placer = new CardPlacer();
  readonly #rects: MapRects;
  readonly #anchors: MapAnchors;
  readonly #onroom: (room: CardRoom) => void;
  #told: CardRoom = NO_ROOM;

  constructor(
    map: MapFile,
    anchors: MapAnchors,
    onroom: (room: CardRoom) => void = () => undefined,
  ) {
    this.#rects = new MapRects(map, anchors);
    this.#anchors = anchors;
    this.#onroom = onroom;
  }

  /** The place of the card `seq`; null: not placed yet. */
  of(seq: number): Placed | null {
    return seq === this.#seq ? this.#place : null;
  }

  /** The place as the styles of the card, which is drawn at the interface scale; null: not placed yet. */
  styles(seq: number): { left: string; top: string; width: string } | null {
    const place = this.of(seq);
    if (place === null) return null;
    const px = (v: number): string => `${(v / settings.matchScale).toFixed(3)}px`;
    return { left: px(place.x), top: px(place.y), width: px(place.w) };
  }

  /** The last frame found no spot for a card that waits. */
  get missed(): boolean {
    return this.#placer.missed;
  }

  /** One frame. `plate`: the card; `host`: the layer over the map, as large as the view of the match. */
  frame(about: CardAbout | null, plate: HTMLElement | null, host: HTMLElement | null): void {
    const camera = this.#anchors.camera?.() ?? { fitted: true, easing: false };
    const shown = plate === null ? null : about;
    this.#placer.step(
      {
        card: shown?.seq ?? null,
        shapes: () => (plate === null ? [] : measured(plate)),
        scene: () => {
          const area = cardArea(host);
          return cardScene(
            this.#rects,
            this.#anchors,
            area,
            shown?.target ?? null,
            shown?.named(this.#rects, area) ?? [],
            shown?.ahead?.(this.#rects, area) ?? [],
          );
        },
        mayMove: shown?.paused === true && camera.fitted,
        easing: camera.easing,
        waits: shown?.waits === true,
        page: [window.innerWidth, window.innerHeight, settings.matchScale].join('x'),
        strip: () => ({
          x: Math.round((window.innerWidth - stripWidth()) / 2),
          y: host?.getBoundingClientRect().bottom ?? window.innerHeight,
        }),
      },
      performance.now(),
    );
    const { place, room, dock } = this.#placer;
    this.docked = dock > 0;
    const was = this.#place;
    if (place?.x !== was?.x || place?.y !== was?.y || place?.w !== was?.w) this.#place = place;
    this.#seq = shown?.seq ?? -1;
    if (room !== this.#told.room || dock !== this.#told.dock) {
      this.#told = { room, dock };
      this.#onroom(this.#told);
    }
    this.leader =
      place === null || plate === null || shown?.target == null
        ? null
        : leaderLine(shown.target, place, { w: place.w, h: heightOf(plate) });
  }

  /** The card is gone for good: the map gets its room back. */
  destroy(): void {
    if (this.#told.room + this.#told.dock > 0) this.#onroom(NO_ROOM);
  }
}

function stripWidth(): number {
  return Math.min(STRIP.most * settings.matchScale, window.innerWidth - 2 * STRIP.side);
}

/** The height of the card on the page. */
const heightOf = (plate: HTMLElement): number => plate.offsetHeight * settings.matchScale;

/** The height the card has at each width; the last one is that of the strip. */
function measured(plate: HTMLElement): Size[] {
  const before = plate.style.width;
  const scale = settings.matchScale;
  const sizes = [...WIDTHS.map((w) => w * scale), stripWidth()].map((w) => {
    plate.style.width = `${(w / scale).toFixed(3)}px`;
    return { w, h: heightOf(plate) };
  });
  plate.style.width = before;
  return sizes;
}
