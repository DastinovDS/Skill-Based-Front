/**
 * Where the signs stand and how they move. One sign for each side of the screen: the most urgent city of the
 * side, the others look out from behind it. It stands where the way from the middle of the screen to its city
 * leaves the screen, and steps aside along the edge from the band of the capital and from the pieces of the
 * interface. A click takes the camera to the city.
 */
import type { MapFile } from '@client/protocol.gen.ts';
import { easeSettle } from '@client/theme/tokens.ts';
import { exitOf, type Rect } from '../capital-danger/track.ts';
import { draw, REACH, type FormId, type Side } from './signs.ts';
import { RANK, type Kind, type Threat } from './threats.ts';

const NS = 'http://www.w3.org/2000/svg';
/** It comes with a settle, goes quickly, ms. */
const IN = 320;
const OUT = 160;
/** The call for attention: beats of this period, ms, and how many (motion.md 4). */
const BEAT = 900;
const BEATS: Readonly<Record<Kind, number>> = { fight: 3, plan: 2, taken: 0 };
/** A city counts as in view once this much of it is on the screen, css px from its middle to the edge. */
const IN_VIEW = 6;
/** How far a sign steps aside for a city in view, css px. */
const ASIDE = 90;
/** How many signs lie in a pile at most. */
const PILE = 3;

export interface Input {
  readonly form: FormId;
  readonly threats: readonly Threat[];
  readonly tick: number;
  readonly map: MapFile;
  /** The part of the screen the map is seen in. */
  readonly view: Rect;
  /** What a sign must not lie on: the band of the capital, the strip, a menu. */
  readonly busy: readonly Rect[];
  /** What it leaves readable if a step aside is enough: the cities in view and their names. */
  readonly soft: readonly Rect[];
  readonly place: (node: number) => { x: number; y: number };
  readonly own: string;
  readonly enemy: string;
  readonly still: boolean;
  /** The capital beats: nothing else moves. */
  readonly alarm: boolean;
  /** The piece of the map round a city, for the inset. */
  readonly ground: (node: number, taken: boolean) => string;
}
interface Pile {
  readonly side: Side;
  readonly all: readonly Threat[];
  readonly x: number;
  readonly y: number;
  /** The way along the edge the others lie, +1 or -1. */
  readonly step: number;
}
interface Shown {
  readonly root: SVGGElement;
  readonly key: string;
  readonly side: Side;
  there: number;
  gone: boolean;
  /** How far aside it stands now, eased. */
  aside: number;
  html: string;
}

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const upright = (s: Side): boolean => s === 'left' || s === 'right';

export class EdgeSigns {
  private readonly shown: Shown[] = [];
  /** What stood last, for the checks and the keyboard. */
  piles: readonly Pile[] = [];

  constructor(
    private readonly root: SVGSVGElement,
    private readonly go: (node: number) => void,
    private readonly name: (node: number) => string,
  ) {}

  clear(): void {
    for (const s of this.shown.splice(0)) s.root.remove();
    this.piles = [];
  }

  update(i: Input, ms: number): void {
    const piles = this.lay(i);
    this.piles = piles.map((p) => p.pile);
    // One call moves at a time: the most urgent of the ones that are still young.
    const young = piles
      .map(({ pile }) => pile.all[0] as Threat)
      .filter((t) => (i.tick - t.from) * 100 < BEAT * BEATS[t.kind])
      .sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.from - a.from)[0];
    for (const { pile, aside } of piles) {
      const top = pile.all[0] as Threat;
      const key = `${pile.side}:${String(top.node)}`;
      let s = this.shown.find((x) => x.key === key && !x.gone);
      if (s === undefined) {
        const root = document.createElementNS(NS, 'g');
        root.setAttribute('class', 'sign');
        root.setAttribute('tabindex', '0');
        root.setAttribute('role', 'button');
        root.addEventListener('click', () => this.go(top.node));
        root.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          this.go(top.node);
        });
        this.root.append(root);
        s = { root, key, side: pile.side, there: i.still || ms === 0 ? 1 : 0, gone: false, aside, html: '' };
        this.shown.push(s);
      }
      s.there = i.still || ms === 0 ? 1 : Math.min(1, s.there + ms / IN);
      s.aside = i.still || ms === 0 ? aside : s.aside + (aside - s.aside) * Math.min(1, ms / 90);
      const age = (i.tick - top.from) * 100;
      const beat = top === young && !i.still && !i.alarm ? 0.5 - 0.5 * Math.cos((2 * Math.PI * age) / BEAT) : 0;
      this.paint(s, pile, i, beat, age);
    }
    const now = new Set(piles.map(({ pile }) => `${pile.side}:${String((pile.all[0] as Threat).node)}`));
    for (const s of [...this.shown]) {
      if (!s.gone && now.has(s.key)) continue;
      s.gone = true;
      s.there -= i.still || ms === 0 ? 1 : ms / OUT;
      if (s.there > 0) {
        s.root.setAttribute('opacity', s.there.toFixed(2));
        continue;
      }
      s.root.remove();
      this.shown.splice(this.shown.indexOf(s), 1);
    }
  }

  /** The piles of the four sides and how far each stands aside from its own place. */
  private lay(i: Input): { pile: Pile; aside: number }[] {
    const { view } = i;
    const reach = REACH[i.form];
    const sides = new Map<Side, { t: Threat; u: number }[]>();
    for (const t of i.threats) {
      const at = i.place(t.node);
      if (at.x > view.x0 + IN_VIEW && at.x < view.x1 - IN_VIEW && at.y > view.y0 + IN_VIEW && at.y < view.y1 - IN_VIEW) continue;
      const out = exitOf(view, at);
      const side: Side = out.x <= view.x0 + 0.01 ? 'left' : out.x >= view.x1 - 0.01 ? 'right' : out.y <= view.y0 + 0.01 ? 'top' : 'bottom';
      const list = sides.get(side) ?? [];
      list.push({ t, u: upright(side) ? out.y : out.x });
      sides.set(side, list);
    }
    const out: { pile: Pile; aside: number }[] = [];
    for (const [side, found] of sides) {
      const all = found.sort((a, b) => RANK[a.t.kind] - RANK[b.t.kind] || a.t.from - b.t.from);
      const [lo, hi] = upright(side) ? [view.y0, view.y1] : [view.x0, view.x1];
      const n = Math.min(PILE, all.length) - 1;
      const { u } = all[0] as { u: number };
      const step = u < (lo + hi) / 2 ? 1 : -1;
      const pad = reach.along + 6;
      const more = n * reach.step;
      const least = lo + pad + (step < 0 ? more : 0);
      const most = hi - pad - (step > 0 ? more : 0);
      const depth = side === 'left' || side === 'top' ? 1 : -1;
      const wall = side === 'left' ? view.x0 : side === 'right' ? view.x1 : side === 'top' ? view.y0 : view.y1;
      // The boxes of the interface it would lie on, as stretches of the edge.
      const [near, far] = [wall, wall + depth * (reach.edge + reach.deep)];
      const stretch = (list: readonly Rect[]): (readonly [number, number])[] =>
        list.flatMap((b) => {
          const [d0, d1, a, c] = upright(side) ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
          return d1 > Math.min(near, far) && d0 < Math.max(near, far) ? [[a, c] as const] : [];
        });
      const [hard, soft] = [stretch(i.busy), stretch(i.soft)];
      const clear = (v: number, list: readonly (readonly [number, number])[], air: number): boolean => {
        const [a, c] = [v - reach.along - (step < 0 ? more : 0) - air, v + reach.along + (step > 0 ? more : 0) + air];
        return list.every(([p, q]) => c <= p || a >= q);
      };
      const seek = (from: number, way: number, ok: (v: number) => boolean): number | undefined => {
        for (let d = 0; d <= way; d += 2) for (const v of [from + d, from - d]) if (v >= least && v <= most && ok(v)) return v;
        return undefined;
      };
      const base = clamp(u, least, Math.max(least, most));
      const at = seek(base, ASIDE, (v) => clear(v, hard, 6) && clear(v, soft, 0)) ?? seek(base, hi - lo, (v) => clear(v, hard, 6)) ?? base;
      const c = wall + depth * reach.edge;
      out.push({ pile: { side, all: all.map((x) => x.t), x: upright(side) ? c : base, y: upright(side) ? base : c, step }, aside: at - base });
    }
    return out;
  }

  private paint(s: Shown, p: Pile, i: Input, beat: number, age: number): void {
    const reach = REACH[i.form];
    const [nx, ny] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[p.side] as [number, number];
    // The ones behind are a little smaller and stay at the edge: the pile goes back.
    const behind = (k: number): string => {
      const small = 1 - 0.1 * k;
      const [back, d] = [reach.edge * (1 - small), p.step * (reach.step + reach.along * 0.1) * k];
      return `translate(${(nx * back + (nx === 0 ? d : 0)).toFixed(1)} ${(ny * back + (ny === 0 ? d : 0)).toFixed(1)}) scale(${small.toFixed(2)})`;
    };
    const [x, y] = upright(p.side) ? [p.x, p.y + s.aside] : [p.x + s.aside, p.y];
    const look = (t: Threat, solid: number, b: number, behind = false): string => {
      const c = i.place(t.node);
      const taken = t.kind === 'taken';
      return draw({ form: i.form, kind: t.kind, way: t.way, held: t.held, side: p.side, out: Math.atan2(c.y - y, c.x - x), own: i.own, enemy: i.enemy, solid, beat: b, behind, ...(i.form === '3' ? { ground: i.ground(t.node, taken) } : {}) });
    };
    const top = p.all[0] as Threat;
    const grown = i.still ? 1 : easeSettle(age / IN);
    const solid = top.kind === 'plan' ? 0 : top.before === 'plan' ? grown : 1;
    let html = p.all
      .slice(1, PILE)
      .map((t, k) => `<g transform="${behind(k + 1)}">${look(t, t.kind === 'plan' ? 0 : 1, 0, true)}</g>`)
      .reverse()
      .join('');
    html += look(top, solid, beat);
    // At least 44 px to hit.
    html += `<circle class="hit" r="24" fill="transparent"/><title>${this.name(top.node)}</title>`;
    if (html !== s.html) s.root.innerHTML = s.html = html;
    const come = i.still ? 1 : easeSettle(s.there);
    const push = (1 - come) * (reach.edge + reach.deep) * 0.6;
    const [ox, oy] = [nx * push, ny * push];
    s.root.setAttribute('transform', `translate(${(x + ox).toFixed(1)} ${(y + oy).toFixed(1)}) scale(${(1 + 0.08 * beat).toFixed(3)})`);
    s.root.setAttribute('opacity', come.toFixed(2));
    s.root.setAttribute('aria-label', `${this.name(top.node)}: ${{ fight: 'a fight', plan: 'the enemy is coming', taken: 'taken' }[top.kind]}${p.all.length > 1 ? `, and ${String(p.all.length - 1)} more on this side` : ''}`);
  }
}
