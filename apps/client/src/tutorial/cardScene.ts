/**
 * What a card of the tutorial or a hint keeps clear of, read from the page and the map (#1092): the
 * pieces of the interface, the open menus, and the rectangles of the things on the map by name.
 * Client px. `cardPlace.ts` finds the spot.
 */
import { pageRect } from '../hud/pageRect.ts';
import { settings } from '../app/settingsState.svelte.ts';
import type { MapFile } from '../protocol.gen.ts';
import type { MapAnchors } from '../render/anchors.ts';
import { BIG_RING } from '../hud/radial.ts';
import type { CardScene, Soft } from './cardPlace.ts';
import type { CardRects } from './cardRects.ts';
import type { Rect, Target } from './leader.ts';

/**
 * Every piece of the interface that may be on screen. A tooltip is not among them: it comes with the
 * pointer and keeps clear of the card itself (`MapTip`).
 */
const INTERFACE = [
  '.hud .bar',
  '.alerts > .strip',
  '.alerts > .key',
  '.toasts > *',
  '.edge-signs .edge-sign',
  '.hud > .card',
  '.hud > .legend',
  '.hud > .renderer',
  '.hud > .banner',
  '.radial svg[role="menu"]',
  '.dock > *',
].join(',');
/** Kept free round a piece of the interface, px. */
const HUD_GAP = 8;
/** Kept free under the last notice for the next one, px at the interface scale 100 %. */
const TOAST_ROOM = 52;
/** The outline of a marked piece of the interface reaches so far, px. */
const OUTLINE = 14;
/** A mark round a place reaches so far past its ring, px, at the usual size of a place on the page. */
const MARK = 26;
const PLACE_R = 22;
/** The price of 64 px of what may be covered, px of distance. */
const PRICE = { place: 8, sign: 8, road: 0.6, walker: 12, arrow: 12 } as const;
/** Kept free at the edges of the page, px. */
const EDGE = 10;

const grown = (r: DOMRect, by: number): Rect => [r.x - by, r.y - by, r.right + by, r.bottom + by];

/** The interface on screen, with room for the next notice. */
export function interfaceRects(): Rect[] {
  const out: Rect[] = [];
  for (const el of document.querySelectorAll(INTERFACE)) {
    const r = pageRect(el);
    if (r.width > 0 && r.height > 0) out.push(grown(r, HUD_GAP));
  }
  const stack = document.querySelector('.toasts');
  const toasts = stack === null ? undefined : pageRect(stack);
  if (toasts !== undefined && toasts.width > 0 && toasts.height > 0) {
    const next = toasts.bottom + TOAST_ROOM * settings.matchScale;
    out.push([toasts.x - HUD_GAP, toasts.y, toasts.right + HUD_GAP, next]);
  }
  return out;
}

/** A piece of the interface by its `data-coach` name; null: not on screen. */
export function hudRect(piece: string): DOMRect | null {
  const host = document.querySelector(`[data-coach="${piece}"]`);
  const el = piece === 'alerts' ? (host?.querySelector('.strip') ?? null) : host;
  if (el === null) return null;
  const rect = pageRect(el);
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

export const outlined = (rect: DOMRect): Rect => grown(rect, OUTLINE);

/** The page between the top bar and the lower edge of the match. */
export function cardArea(host: HTMLElement | null): Rect {
  const bar = document.querySelector('.hud .bar');
  const top = bar === null ? 56 : pageRect(bar).bottom;
  const match = host?.getBoundingClientRect();
  return [
    EDGE,
    top + HUD_GAP,
    window.innerWidth - EDGE,
    (match?.bottom ?? window.innerHeight) - EDGE,
  ];
}

/** The ring a menu opens with round a place; the page keeps it inside. */
export function menuRoom(x: number, y: number, area: Rect): Rect {
  const r = BIG_RING.outer * settings.matchScale + HUD_GAP;
  const cx = Math.min(Math.max(x, area[0] + r), Math.max(area[0] + r, area[2] - r));
  const cy = Math.min(Math.max(y, area[1] + r), Math.max(area[1] + r, area[3] - r));
  return [cx - r, cy - r, cx + r, cy + r];
}

/** The rectangles of the things on the map a card may name. */
export class MapRects implements CardRects {
  private readonly map: MapFile;
  private readonly anchors: MapAnchors;

  constructor(map: MapFile, anchors: MapAnchors) {
    this.map = map;
    this.anchors = anchors;
  }

  /** The middle of a place: where a click on it goes. */
  middle(node: number): { x: number; y: number } | null {
    const a = this.anchors.node(node);
    return a === null ? null : { x: a.x, y: a.y };
  }

  /** A place with the mark round it, its signs, its name, its recruits. */
  place(node: number, mark = MARK): Rect[] {
    const a = this.anchors.node(node);
    if (a === null) return [];
    // The Compass is drawn on the map: it grows with a map drawn near.
    const r = Math.max(a.reach ?? a.r, a.r + mark * Math.max(1, a.r / PLACE_R));
    return [[a.x - r, a.y - r, a.x + r, a.y + r], ...(this.anchors.signsOf?.(node) ?? [])];
  }

  /** The road between two places, end to end. */
  road(a: number, b: number): Rect[] {
    const edge = this.map.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    return edge === undefined ? [] : [...(this.anchors.road?.(edge.id) ?? [])];
  }

  /** The figures of the opponent on the roads at a place. */
  enemies(node: number): Rect[] {
    return (this.anchors.walkers?.() ?? [])
      .filter((w) => !w.own && this.touches(w.edge, node))
      .map((w) => w.box);
  }

  /** The arrows of the planned orders at a place. */
  arrows(node: number): Rect[] {
    return (this.anchors.arrows?.() ?? []).flatMap((a) => (a.target === node ? a.boxes : []));
  }

  /** The fights with everyone who waits before one. */
  fights(): Rect[] {
    const waiting = (this.anchors.walkers?.() ?? []).filter((w) => w.waiting).map((w) => w.box);
    return [...(this.anchors.fights?.() ?? []), ...waiting];
  }

  bonus(): Rect[] {
    const box = this.anchors.bonus?.() ?? null;
    return box === null ? [] : [box];
  }

  /** The band of the own capital in danger at the edge of the screen (#1089). */
  band(): Rect[] {
    return [...(this.anchors.capital?.() ?? [])];
  }

  /** What the text does not name: covered only when it must be. */
  rest(): Soft[] {
    const out: Soft[] = [];
    for (const node of this.map.nodes) {
      for (const box of this.place(node.id, 8)) out.push({ box, weight: PRICE.place });
    }
    for (const edge of this.map.edges)
      for (const box of this.anchors.road?.(edge.id) ?? []) out.push({ box, weight: PRICE.road });
    for (const { boxes } of this.anchors.arrows?.() ?? [])
      for (const box of boxes) out.push({ box, weight: PRICE.arrow });
    for (const w of this.anchors.walkers?.() ?? []) out.push({ box: w.box, weight: PRICE.walker });
    return out;
  }

  private touches(edge: number, node: number): boolean {
    const e = this.map.edges.find((x) => x.id === edge);
    return e !== undefined && (e.a === node || e.b === node);
  }
}

/** The scene of a card: what it names (`named`) and the interface are kept, the rest may give way. */
export function cardScene(
  rects: MapRects,
  anchors: MapAnchors,
  area: Rect,
  target: Target | null,
  named: readonly Rect[],
  ahead: readonly Rect[],
): CardScene {
  return {
    area,
    keep: [...interfaceRects(), ...rects.fights(), ...rects.band(), ...named],
    ahead,
    soft: rects.rest(),
    signs: anchors.signs?.() ?? [],
    target,
  };
}
