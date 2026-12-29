/**
 * The other own cities in trouble out of view: the city itself, pressed to the edge of the screen (the form
 * the owner chose, ui-style 88). A stand-in, only here to see the seal of the capital beside it: the sign
 * itself is designed in #1100. Broken ring: an enemy plan; whole: a fight; the enemy's colour: taken.
 */
import { incomingNodes, threatOfEvent, type ThreatKind } from '@client/match/threats.ts';
import { PLAYER_COLOURS } from '@client/theme/tokens.ts';
import { HELMET_PATHS } from '@client/units/helmet.ts';
import type { Film } from '../fight-line-up/engine.ts';
import { look } from '../fight-line-up/look.ts';
import { cap } from './cap.ts';
import { exitOf, onRect, rectTrack, type Rect } from './track.ts';

const NS = 'http://www.w3.org/2000/svg';
const R = 15;
const TAKEN = 60;
const RANK: Record<ThreatKind, number> = { attack: 0, incoming: 1, captured: 2 };

const helmet = (side: 'own' | 'enemy', x: number, w: number, colour: string): string => {
  const p = HELMET_PATHS[side];
  const turn = side === 'enemy' ? `translate(${String(x + w / 2)} ${String(-w / 2)}) scale(${String(-w / 100)} ${String(w / 100)})` : `translate(${String(x - w / 2)} ${String(-w / 2)}) scale(${String(w / 100)})`;
  return `<g transform="${turn}" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${p.dome}" stroke="#060504" stroke-width="22"/><path d="${p.strap}" stroke="#ccc0a6" stroke-width="8"/><path d="${p.dome}" fill="${colour}" stroke="#ccc0a6" stroke-width="7"/></g>`;
};

export class EdgeCities {
  private readonly root: SVGGElement;
  private drawn = '';

  constructor(svg: SVGSVGElement) {
    this.root = document.createElementNS(NS, 'g');
    svg.append(this.root);
  }

  clear(): void {
    this.root.innerHTML = this.drawn = '';
  }

  draw(film: Film, tick: number, view: Rect, place: (node: number) => { x: number; y: number }): void {
    const snap = film.snaps[Math.min(film.snaps.length - 1, Math.max(0, Math.floor(tick)))];
    if (snap === undefined) return;
    const worst = new Map<number, ThreatKind>();
    const add = (node: number | null | undefined, kind: ThreatKind): void => {
      if (node === null || node === undefined || node === cap.node) return;
      const known = worst.get(node);
      if (known === undefined || RANK[kind] < RANK[known]) worst.set(node, kind);
    };
    for (const f of snap.view.fights) if (f.node !== null && snap.view.nodes[f.node]?.owner === 0) add(f.node, 'attack');
    for (const n of incomingNodes(snap, 0)) add(n, 'incoming');
    for (const e of film.events) {
      const age = film.start + tick - e.tick;
      if (age < 0 || age >= TAKEN) continue;
      const t = threatOfEvent(e, 0, (n) => film.snaps[Math.max(0, e.tick - film.start - 1)]?.view.nodes[n]?.owner);
      if (t?.kind === 'captured') add(t.node, t.kind);
    }
    const [own, enemy] = (look.colours ?? ['lapis', 'minium']).map((c) => `#${PLAYER_COLOURS[c].toString(16).padStart(6, '0')}`) as [string, string];
    const d = R + 9;
    const rim: Rect = { x0: view.x0 + d, y0: view.y0 + d, x1: view.x1 - d, y1: view.y1 - d };
    const track = rectTrack(rim);
    const taken: { x: number; y: number }[] = [];
    const free = (p: { x: number; y: number }): boolean => {
      const b = cap.band;
      return (b === null || p.x < b.x0 - d || p.x > b.x1 + d || p.y < b.y0 - d || p.y > b.y1 + d) && taken.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 2 * R + 12);
    };
    let out = '';
    for (const [node, kind] of [...worst].sort((a, b) => RANK[a[1]] - RANK[b[1]])) {
      const at = place(node);
      if (at.x > view.x0 && at.x < view.x1 && at.y > view.y0 && at.y < view.y1) continue;
      const u = onRect(rim, exitOf(rim, at));
      let p = track.point(u).at;
      for (let s = 0; s < 600 && !free(p); s += 4) p = [track.point(u + s).at, track.point(u - s).at].find(free) ?? p;
      taken.push(p);
      const tone = kind === 'captured' ? enemy : '#e6ab42';
      const way = Math.atan2(at.y - p.y, at.x - p.x);
      const [c, s] = [Math.cos(way), Math.sin(way)];
      const tip = `${String(c * (R + 9))},${String(s * (R + 9))} ${String(c * (R + 1) - s * 5)},${String(s * (R + 1) + c * 5)} ${String(c * (R + 1) + s * 5)},${String(s * (R + 1) - c * 5)}`;
      const inside = kind === 'attack' ? helmet('own', -5.5, 14, own) + helmet('enemy', 5.5, 14, enemy) : kind === 'incoming' ? helmet('own', 0, 18, own) : helmet('enemy', 0, 18, enemy);
      const ring = kind === 'incoming' ? ` stroke-dasharray="${String((2 * Math.PI * R) / 8 - 4)} 4"` : '';
      out += `<g transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><polygon points="${tip}" fill="${tone}" stroke="#060504" stroke-width="2.4" paint-order="stroke"/><circle r="${String(R + 2.6)}" fill="#0e0c09" fill-opacity=".94"/><circle r="${String(R)}" fill="none" stroke="${tone}" stroke-width="1.6"${ring}/>${inside}</g>`;
    }
    if (out !== this.drawn) this.root.innerHTML = this.drawn = out;
  }
}
