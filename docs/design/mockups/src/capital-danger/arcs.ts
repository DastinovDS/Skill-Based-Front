/**
 * Today's arcs at the edge of the screen (`hud/EdgeAlerts.svelte`, `match/threats.ts`), driven by the tick
 * of the film instead of the clock. `Today`: for every own city. In the variations the capital has its own
 * sign, and the arcs of the other cities stand still while it beats.
 */
import { arcPath, arcRadius, arrowPoints, centreOf, offscreenAngle, type Point } from '@client/hud/edgeLayout.ts';
import { incomingNodes, threatOfEvent, type ThreatKind } from '@client/match/threats.ts';
import type { Film } from '../fight-line-up/engine.ts';

const LIFE = 60;
const FADE = 15;
const PULSE = 9;
const NS = 'http://www.w3.org/2000/svg';
const RANK: Record<ThreatKind, number> = { captured: 0, attack: 1, incoming: 2 };

export class Arcs {
  private readonly pool: { group: SVGGElement; path: SVGPathElement; head: SVGPolygonElement }[] = [];

  constructor(root: SVGSVGElement) {
    for (let i = 0; i < 6; i++) {
      const group = document.createElementNS(NS, 'g');
      const path = document.createElementNS(NS, 'path');
      const head = document.createElementNS(NS, 'polygon');
      group.append(path, head);
      root.append(group);
      this.pool.push({ group, path, head });
    }
  }

  draw(film: Film, tick: number, view: { left: number; top: number; right: number; bottom: number }, place: (node: number) => Point, without: number | null, still: boolean): void {
    const i = Math.min(film.snaps.length - 1, Math.max(0, Math.floor(tick)));
    const snap = film.snaps[i];
    if (snap === undefined) return;
    const worst = new Map<number, { kind: ThreatKind; left: number | null }>();
    const add = (node: number, kind: ThreatKind, left: number | null): void => {
      const known = worst.get(node);
      if (node !== without && (known === undefined || RANK[kind] < RANK[known.kind])) worst.set(node, { kind, left });
    };
    for (const e of film.events) {
      const age = film.start + tick - e.tick;
      if (age < 0 || age >= LIFE) continue;
      const before = film.snaps[Math.max(0, e.tick - film.start - 1)];
      const t = threatOfEvent(e, 0, (n) => before?.view.nodes[n]?.owner);
      if (t !== null) add(t.node, t.kind, LIFE - age);
    }
    for (const n of incomingNodes(snap, 0)) add(n, 'incoming', null);
    let used = 0;
    const [middle, radius] = [centreOf(view), arcRadius(view)];
    for (const [node, { kind, left }] of worst) {
      const shape = this.pool[used];
      const angle = offscreenAngle(view, place(node));
      if (shape === undefined || angle === null) continue;
      used++;
      shape.path.setAttribute('d', arcPath(middle, radius, angle));
      shape.head.setAttribute('points', arrowPoints(middle, radius, angle));
      shape.group.setAttribute('class', `arc ${kind}`);
      const pulse = still ? 1 : 0.7 + 0.3 * Math.sin((2 * Math.PI * tick) / PULSE);
      shape.group.setAttribute('opacity', String((kind === 'incoming' ? 0.9 : pulse) * (left === null ? 1 : Math.min(1, left / FADE))));
      shape.group.setAttribute('visibility', 'visible');
    }
    for (const { group } of this.pool.slice(used)) group.setAttribute('visibility', 'hidden');
  }
}
