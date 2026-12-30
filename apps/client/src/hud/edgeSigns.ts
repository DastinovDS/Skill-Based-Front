/**
 * The signs at the screen edge on the screen (ui-style 94): every city out of view has a tab of its own that
 * knows its pile and its place in it (`edgePiles.ts`), so a tab that joins a pile is seen to slide behind another
 * one, and out again. With the camera a tab moves at once; only a change of place is eased. Its elements are made
 * when the city gets a sign; a frame only sets the attributes that changed.
 */
import type { CityThreat } from '../match/cityThreats.ts';
import { DURATION, easeSettle } from '../theme/tokens.ts';
import { EdgeCalls } from './edgeCalls.ts';
import { OUT, Piles, REACH, SEEN, type Ground, type Pile } from './edgePiles.ts';
import {
  TURN,
  outline,
  picture,
  rimAmber,
  rimDashes,
  smallAt,
  smallPicture,
  type Shape,
  type Told,
} from './edgeSignShapes.ts';

/** It comes with a settle and goes quickly; it joins, parts or steps aside in between, ms. */
const IN_MS = DURATION.change;
const GO_MS = DURATION.quick;
const MOVE_MS = 220;
/** It comes in from so far out, css px. */
const PUSH = 24;
/** A step longer than this is not played as a way: the tab goes and comes anew, css px. */
const FAR = 150;
/** A place that differs by less follows at once, css px. */
const STEP = 4;
/** A tab grows by so much at the height of a beat. */
const SWELL = 0.08;
/** The side of the square that takes a click, css px. */
export const TARGET = 48;
/** The camera is on its way to a city for this long after a click at most, ms. */
const TRIP_MS = 600;

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Input extends Ground {
  /** The clock of the page, ms. */
  readonly now: number;
  /** Less motion. */
  readonly still: boolean;
  /** The capital calls: no other sign pulses. */
  readonly alarm: boolean;
}

/** The elements of a tab, and what was last written to them. */
interface Parts {
  readonly root: HTMLButtonElement;
  readonly body: SVGGElement;
  readonly plate: SVGPathElement;
  readonly fine: SVGPathElement;
  readonly rim: SVGPathElement;
  readonly large: SVGGElement;
  readonly small: SVGGElement;
  readonly written: Map<string, string>;
}

interface Place {
  readonly x: number;
  readonly y: number;
  /** How far back in the pile: 0 on top; between two while it moves. */
  readonly back: number;
}

interface Tab {
  readonly parts: Parts;
  threat: CityThreat;
  pile: Pile;
  /** Its place in the pile. */
  back: number;
  /** How much of it is there, 0..1; it goes. */
  there: number;
  gone: boolean;
  /** The change of place under way: from here (off its place now), and its age, ms. */
  off: Place;
  age: number;
  /** Where it was drawn last. */
  at: Place;
}

const HERE: Place = { x: 0, y: 0, back: 0 };

function element<K extends 'svg' | Shape['tag']>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, tag);
}

function build({ tag, attrs, inside = [] }: Shape): SVGElement {
  const node = element(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...inside.map(build));
  return node;
}

function makeParts(): Parts {
  const root = document.createElement('button');
  root.type = 'button';
  root.className = 'edge-sign';
  const svg = element('svg');
  svg.setAttribute('viewBox', [-TARGET / 2, -TARGET / 2, TARGET, TARGET].join(' '));
  svg.setAttribute('aria-hidden', 'true');
  const [body, large, small] = [element('g'), element('g'), element('g')];
  const [plate, fine, rim] = [element('path'), element('path'), element('path')];
  plate.setAttribute('class', 'plate');
  fine.setAttribute('class', 'fine');
  rim.setAttribute('class', 'rim');
  body.append(plate, fine, rim);
  svg.append(body, large, small);
  root.append(svg);
  return { root, body, plate, fine, rim, large, small, written: new Map() };
}

export class EdgeSigns {
  readonly #tabs = new Map<number, Tab>();
  readonly #layout = new Piles();
  readonly #calls = new EdgeCalls();
  #piles: readonly Pile[] = [];
  /** The city the last click went to, and when, while the camera is on its way. */
  #trip: { readonly node: number; readonly at: number } | null = null;
  #last = 0;

  constructor(
    private readonly root: HTMLElement,
    /** Takes the camera to a city. */
    private readonly go: (node: number) => void,
    /** What a pile says: every city by its name, the top one first. */
    private readonly says: (pile: readonly CityThreat[]) => string,
  ) {}

  /** The piles that stand now. */
  get piles(): readonly Pile[] {
    return this.#piles;
  }

  destroy(): void {
    for (const { parts } of this.#tabs.values()) parts.root.remove();
    this.#tabs.clear();
  }

  /** Draws a frame, `ms` after the one before; `true` while a sign is on the screen. */
  update(input: Input, ms: number): boolean {
    const { now, still } = input;
    this.#last = now;
    const held = [...this.#tabs.values()].find((t) => t.parts.root === document.activeElement);
    const pile = held?.pile;
    this.#piles = this.#layout.lay(input);
    if (this.#trip !== null) {
      const { node, at } = this.#trip;
      if (!this.#layout.has(node) || now - at > TRIP_MS) this.#trip = null;
    }
    const tops = this.#piles.flatMap((p) => p.all.slice(0, 1));
    const call = this.#calls.next(tops, now, still || input.alarm);
    const live = new Set<number>();
    for (const p of this.#piles) {
      p.all.forEach((threat, back) => {
        live.add(threat.node);
        this.#place(threat, p, back, still, ms);
      });
    }
    for (const [node, tab] of [...this.#tabs]) {
      if (!live.has(node)) {
        tab.gone = true;
        tab.there -= still ? 1 : ms / GO_MS;
        if (tab.there <= 0) {
          tab.parts.root.remove();
          this.#tabs.delete(node);
          continue;
        }
      }
      this.#paint(tab, input, call?.node === node ? call.beat : 0);
    }
    if (pile !== undefined) this.#keepFocus(pile);
    return this.#tabs.size > 0;
  }

  /** The top city of the pile; clicked again while the camera is still on its way, the next one behind it. */
  #click(node: number): void {
    const pile = this.#piles.find((p) => p.all.some((t) => t.node === node));
    if (pile === undefined) return;
    const last = pile.all.findIndex((t) => t.node === this.#trip?.node);
    const next = pile.all[(last + 1) % pile.all.length];
    if (next === undefined) return;
    this.#trip = { node: next.node, at: this.#last };
    this.go(next.node);
  }

  #make(node: number): Parts {
    const parts = makeParts();
    const { root } = parts;
    // The mouse leaves the focus where it is: `Space` and `Enter` stay the keys of the match.
    root.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    root.addEventListener('click', () => {
      this.#click(node);
    });
    // On a focused sign they are the sign's: they do not reach the keys of the match.
    const own = (event: KeyboardEvent): boolean => {
      if (event.key !== 'Enter' && event.key !== ' ') return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    root.addEventListener('keydown', (event) => {
      if (own(event) && !event.repeat) this.#click(node);
    });
    root.addEventListener('keyup', own);
    this.root.append(root);
    return parts;
  }

  /** Gives the tab of a city its place; a jump of it becomes a movement. */
  #place(threat: CityThreat, pile: Pile, back: number, still: boolean, ms: number): void {
    let tab = this.#tabs.get(threat.node);
    if (tab === undefined) {
      tab = {
        parts: this.#make(threat.node),
        threat,
        pile,
        back,
        there: 0,
        gone: false,
        off: HERE,
        age: MOVE_MS,
        at: { x: pile.x, y: pile.y, back },
      };
      this.#tabs.set(threat.node, tab);
    } else {
      const was = tab.pile;
      // Its place jumped: another sign, another side, a step aside, another place in the pile.
      const jumped =
        was.anchor !== pile.anchor ||
        was.side !== pile.side ||
        Math.abs(was.aside - pile.aside) > STEP ||
        tab.back !== back;
      if (jumped || tab.gone) {
        const off = { x: tab.at.x - pile.x, y: tab.at.y - pile.y, back: tab.at.back - back };
        if (Math.hypot(off.x, off.y) > FAR) Object.assign(tab, { there: 0, age: MOVE_MS });
        else Object.assign(tab, { off, age: 0 });
      } else tab.age += ms;
      Object.assign(tab, { threat, pile, back, gone: false });
    }
    if (still) tab.age = MOVE_MS;
    tab.there = still ? 1 : Math.min(1, tab.there + ms / IN_MS);
  }

  #paint(tab: Tab, { now, still }: Input, beat: number): void {
    const { parts, pile, threat } = tab;
    const { side } = pile;
    if (!tab.gone) {
      const left = 1 - easeSettle(tab.age / MOVE_MS);
      tab.at = {
        x: pile.x + tab.off.x * left,
        y: pile.y + tab.off.y * left,
        back: tab.back + tab.off.back * left,
      };
    }
    const back = Math.min(tab.at.back, SEEN - 1);
    this.#draw(parts, { kind: threat.kind, way: threat.way, side }, back, beat, {
      // A plan that becomes a fight closes its rim.
      solid:
        threat.kind === 'plan'
          ? 0
          : threat.before === 'plan' && !still
            ? easeSettle((now - threat.at) / IN_MS)
            : 1,
    });

    const come = tab.gone ? tab.there : easeSettle(tab.there);
    const out = OUT[side];
    const push = tab.gone ? 0 : (1 - come) * PUSH;
    // The square that takes the click lies on the part of the tab that is to be seen.
    const deep = REACH.lip * back;
    const [x, y] = [tab.at.x + out.x * (push - deep), tab.at.y + out.y * (push - deep)];
    const { root } = parts;
    const seen = Math.min(1, Math.max(0, SEEN - tab.at.back));
    write(parts, 'transform', `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`, (v) => {
      root.style.transform = v;
    });
    const scale = 1 + SWELL * beat;
    const shift = `translate(${(out.x * deep).toFixed(1)}px, ${(out.y * deep).toFixed(1)}px)`;
    write(parts, 'swell', `${shift} scale(${scale.toFixed(3)})`, (v) => {
      (root.firstElementChild as SVGSVGElement).style.transform = v;
    });
    write(parts, 'opacity', (come * seen).toFixed(2), (v) => {
      root.style.opacity = v;
    });
    // The further back, the lower it lies.
    write(parts, 'z', String(tab.gone ? 0 : 100 - tab.back), (v) => {
      root.style.zIndex = v;
    });
    write(parts, 'hit', tab.gone || seen === 0 ? 'none' : 'auto', (v) => {
      root.style.pointerEvents = v;
    });
    // One button for a pile: its top tab.
    const top = tab.back === 0 && !tab.gone;
    write(parts, 'top', String(top), () => {
      root.tabIndex = top ? 0 : -1;
      if (top) root.removeAttribute('aria-hidden');
      else root.setAttribute('aria-hidden', 'true');
    });
    write(parts, 'says', tab.gone ? '' : this.says(pile.all), (v) => {
      root.title = v;
      root.setAttribute('aria-label', v);
    });
  }

  /** The tab itself: its plate, its rim and the picture on it. */
  #draw(parts: Parts, told: Told, back: number, beat: number, rim: { solid: number }): void {
    const { kind, side } = told;
    const { solid } = rim;
    write(parts, 'picture', `${kind} ${side} ${told.way.toFixed(3)}`, () => {
      parts.root.dataset['kind'] = kind;
      parts.body.setAttribute('transform', `rotate(${String(TURN[side])})`);
      parts.large.replaceChildren(...picture(told).map(build));
      parts.small.replaceChildren(...smallPicture(told).map(build));
    });
    // The picture gives way to the small one while the tab goes behind: a tab is never blank.
    const lip = Math.min(1, back);
    write(parts, 'back', `${side} ${back.toFixed(3)}`, () => {
      const shape = outline(back);
      parts.plate.setAttribute('d', shape);
      parts.rim.setAttribute('d', shape);
      parts.fine.setAttribute('d', outline(back, 2.7));
      parts.plate.style.setProperty('--behind', `${(100 * lip).toFixed(0)}%`);
      parts.large.setAttribute('opacity', (1 - lip).toFixed(2));
      parts.small.setAttribute('opacity', lip.toFixed(2));
      const at = smallAt(side, back);
      parts.small.setAttribute('transform', `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`);
    });
    const { length, dash } = rimDashes(back, solid);
    write(parts, 'dash', `${String(length)} ${dash}`, () => {
      parts.rim.setAttribute('pathLength', String(length));
      parts.rim.setAttribute('stroke-dasharray', dash);
      parts.rim.setAttribute(
        'stroke-dashoffset',
        dash === 'none' ? '0' : String(parseFloat(dash) / 2),
      );
    });
    write(parts, 'fine', kind === 'fight' ? (0.75 * solid).toFixed(2) : '0', (v) => {
      parts.fine.setAttribute('opacity', v);
    });
    write(parts, 'amber', beat === 0 ? '' : rimAmber(beat), (v) => {
      parts.root.style.setProperty('--rim', v);
    });
  }

  /** The keyboard stays with what is left of the pile it was on. */
  #keepFocus(held: Pile): void {
    const left = held.all.find((t) => this.#layout.has(t.node));
    const pile = this.#piles.find((p) => p.all.some((t) => t.node === left?.node));
    const top = this.#tabs.get(pile?.all[0]?.node ?? -1);
    if (top !== undefined && document.activeElement !== top.parts.root) top.parts.root.focus();
  }
}

/** Writes a value to the elements only when it changed. */
function write(parts: Parts, key: string, value: string, set: (value: string) => void): void {
  if (parts.written.get(key) === value) return;
  parts.written.set(key, value);
  set(value);
}
