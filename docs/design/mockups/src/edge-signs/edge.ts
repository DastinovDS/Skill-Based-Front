/**
 * The signs at the screen edge on the screen: every city out of view has a tab of its own that knows its pile and
 * its place in it (`piles.ts`), so a tab that joins a pile is seen to slide behind another one, and out again.
 * With the camera a tab moves at once; only a change of place is eased. A click takes the camera to a city.
 */
import { easeSettle } from '@client/theme/tokens.ts';
import { OUT, Piles, SEEN, type Ground, type Pile } from './piles.ts';
import { draw } from './signs.ts';
import { RANK, type Kind, type Threat } from './threats.ts';

const NS = 'http://www.w3.org/2000/svg';
/** It comes with a settle, goes quickly; it joins, parts or steps aside in between, ms. */
const IN = 320;
const GO = 160;
const MOVE = 220;
/** A step longer than this is not played as a way: the tab goes and comes anew, css px. */
const FAR = 150;
/** A place that differs by less follows at once, css px. */
const STEP = 4;
/** The call for attention: beats of this period, ms, and how many (motion.md 4). */
const BEAT = 900;
const BEATS: Readonly<Record<Kind, number>> = { fight: 3, plan: 2, taken: 0 };
const SAYS: Readonly<Record<Kind, string>> = { fight: 'a fight', plan: 'the enemy is coming', taken: 'taken' };

export interface Input extends Ground {
  readonly tick: number;
  readonly own: string;
  readonly enemy: string;
  readonly still: boolean;
  /** The capital beats: nothing else moves. */
  readonly alarm: boolean;
}

interface Tab {
  readonly root: SVGGElement;
  readonly node: number;
  threat: Threat;
  pile: Pile;
  /** How much of it is there, 0..1; it goes. */
  there: number;
  gone: boolean;
  /** The change of place under way: from here (off its place now) and how far back in the pile, its age, ms. */
  off: { x: number; y: number; back: number };
  age: number;
  /** Its place in the pile, and where it was drawn last. */
  back: number;
  at: { x: number; y: number; back: number };
  html: string;
}

export class EdgeSigns {
  private readonly tabs = new Map<number, Tab>();
  private readonly layout = new Piles();
  /** What stood last, for the checks. */
  piles: readonly Pile[] = [];
  /** The city the last click went to, while it is still out of view. */
  private went: number | null = null;

  constructor(
    private readonly root: SVGSVGElement,
    private readonly go: (node: number) => void,
    private readonly name: (node: number) => string,
  ) {}

  clear(): void {
    for (const t of this.tabs.values()) t.root.remove();
    this.tabs.clear();
    this.layout.clear();
    this.piles = [];
    this.went = null;
  }

  /** The top city of the pile; clicked again while the camera is still on its way, the next one behind it. */
  private click(node: number): void {
    const pile = this.piles.find((p) => p.all.some((t) => t.node === node));
    if (pile === undefined) return;
    const last = pile.all.findIndex((t) => t.node === this.went);
    this.went = (pile.all[(last + 1) % pile.all.length] as Threat).node;
    this.go(this.went);
  }

  update(i: Input, ms: number): void {
    const held = [...this.tabs.values()].find((t) => t.root === document.activeElement)?.pile;
    this.piles = this.layout.lay(i);
    if (this.went !== null && !this.layout.has(this.went)) this.went = null;
    const now = i.still || ms === 0;
    // One call moves at a time: the most urgent of the ones that are still young.
    const young = this.piles
      .map((p) => p.all[0] as Threat)
      .filter((t) => (i.tick - t.from) * 100 < BEAT * BEATS[t.kind])
      .sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.from - a.from)[0];
    const live = new Set<number>();
    for (const pile of this.piles)
      pile.all.forEach((threat, back) => {
        live.add(threat.node);
        this.place(threat, pile, back, now, ms);
      });
    for (const tab of [...this.tabs.values()]) {
      if (!live.has(tab.node)) {
        tab.gone = true;
        tab.there -= now ? 1 : ms / GO;
        if (tab.there <= 0) {
          tab.root.remove();
          this.tabs.delete(tab.node);
          continue;
        }
      }
      this.paint(tab, i, tab.threat === young && !i.still && !i.alarm);
    }
    this.sort();
    this.keep(held);
  }

  /** Gives the tab of a city its place; a jump of it becomes a movement. */
  private place(threat: Threat, pile: Pile, back: number, now: boolean, ms: number): void {
    let tab = this.tabs.get(threat.node);
    if (tab === undefined) {
      const root = document.createElementNS(NS, 'g');
      root.setAttribute('class', 'sign');
      root.addEventListener('click', () => {
        this.click(threat.node);
      });
      root.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        this.click(threat.node);
      });
      this.root.append(root);
      tab = { root, node: threat.node, threat, pile, there: 0, gone: false, off: { x: 0, y: 0, back: 0 }, age: MOVE, back, at: { x: pile.x, y: pile.y, back }, html: '' };
      this.tabs.set(threat.node, tab);
    } else {
      const was = tab.pile;
      // Its place jumped: another sign, another side, a step aside, another place in the pile.
      const jumped = was.anchor !== pile.anchor || was.side !== pile.side || Math.abs(was.aside - pile.aside) > STEP || tab.back !== back;
      if (jumped || tab.gone) {
        const off = { x: tab.at.x - pile.x, y: tab.at.y - pile.y, back: tab.at.back - back };
        if (Math.hypot(off.x, off.y) > FAR) Object.assign(tab, { there: 0, age: MOVE });
        else Object.assign(tab, { off, age: 0 });
      } else tab.age += ms;
      Object.assign(tab, { threat, pile, back, gone: false });
    }
    if (now) tab.age = MOVE;
    tab.there = now ? 1 : Math.min(1, tab.there + ms / IN);
  }

  private paint(tab: Tab, i: Input, calls: boolean): void {
    const { pile, threat } = tab;
    const left = 1 - easeSettle(Math.min(1, tab.age / MOVE));
    if (!tab.gone) tab.at = { x: pile.x + tab.off.x * left, y: pile.y + tab.off.y * left, back: tab.back + tab.off.back * left };
    const { x, y } = tab.at;
    const back = Math.min(tab.at.back, SEEN - 1);
    const age = (i.tick - threat.from) * 100;
    const beat = calls ? 0.5 - 0.5 * Math.cos((2 * Math.PI * age) / BEAT) : 0;
    const solid = threat.kind === 'plan' ? 0 : threat.before === 'plan' && !i.still ? easeSettle(Math.min(1, age / IN)) : 1;
    const top = tab.back === 0 && !tab.gone;
    const says = this.says(pile);
    const html =
      draw({ kind: threat.kind, way: threat.way, side: pile.side, own: i.own, enemy: i.enemy, solid, beat, back }) +
      // At least 44 px to hit.
      (top ? `<circle class="hit" r="24" fill="transparent"/>` : '') +
      `<title>${says}</title>`;
    if (html !== tab.html) tab.root.innerHTML = tab.html = html;
    const come = i.still ? 1 : tab.gone ? tab.there : easeSettle(tab.there);
    const push = tab.gone ? 0 : (1 - come) * 24;
    const o = OUT[pile.side];
    tab.root.setAttribute('transform', `translate(${(x + o.x * push).toFixed(1)} ${(y + o.y * push).toFixed(1)}) scale(${(1 + 0.08 * beat).toFixed(3)})`);
    // Past the third the ones behind do not show.
    tab.root.setAttribute('opacity', (come * Math.min(1, Math.max(0, SEEN - tab.at.back))).toFixed(2));
    tab.root.setAttribute('pointer-events', tab.gone ? 'none' : 'auto');
    // One button for a pile: its top tab.
    for (const [k, v] of Object.entries({ role: 'button', tabindex: '0', 'aria-label': says }))
      if (top) tab.root.setAttribute(k, v);
      else tab.root.removeAttribute(k);
    if (top) tab.root.removeAttribute('aria-hidden');
    else tab.root.setAttribute('aria-hidden', 'true');
  }

  /** Every city of a pile by its name, the top one first. */
  private says(p: Pile): string {
    const [first, ...rest] = p.all.map((t) => `${this.name(t.node)}: ${SAYS[t.kind]}`);
    return rest.length === 0 ? (first as string) : `${first as string}. Behind it ${rest.join(', ')}`;
  }

  /** The keyboard stays with what is left of the pile it was on. */
  private keep(held: Pile | undefined): void {
    const left = held?.all.find((t) => this.layout.has(t.node));
    const pile = left === undefined ? undefined : this.piles.find((p) => p.all.some((t) => t.node === left.node));
    const top = pile === undefined ? undefined : this.tabs.get((pile.all[0] as Threat).node);
    if (top !== undefined && document.activeElement !== top.root) top.root.focus();
  }

  /** The further back, the lower it lies. */
  private sort(): void {
    const order = [...this.tabs.values()].sort((a, b) => Number(b.gone) - Number(a.gone) || b.back - a.back || a.node - b.node);
    let next: Element | null = null;
    for (const t of order.reverse()) {
      if (t.root.nextElementSibling !== next) this.root.insertBefore(t.root, next);
      next = t.root;
    }
  }
}
