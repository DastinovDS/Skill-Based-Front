/**
 * What of a city is shown, and when. Every sign has a level: always, when it matters (`moment`: worked out
 * here from the snapshot alone), or only for the city under the pointer or selected. Two ways of holding the
 * rest back: by moment and hover, or all of it on one key.
 */
import type { MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import { easeSettle } from '@client/theme/tokens.ts';

export type SignId = 'room' | 'store' | 'vp' | 'terrain' | 'names' | 'provinces' | 'buildings' | 'builds' | 'recruits' | 'empty' | 'alarms' | 'memory';
export type Level = 'always' | 'moment' | 'hover';
export type Way = 'moment' | 'key';

/** `moment`: when the sign matters, for the page's tooltip. */
export const SIGNS: readonly { readonly id: SignId; readonly name: string; readonly moment: string }[] = [
  { id: 'room', name: 'Ring with the room', moment: 'your units stand there' },
  { id: 'store', name: 'Store', moment: 'next to foreign land, or a build is being paid' },
  { id: 'vp', name: 'Victory points', moment: 'worth more than one' },
  { id: 'terrain', name: 'Terrain chevrons', moment: 'next to foreign land' },
  { id: 'names', name: 'City names', moment: 'a fight, a plan or a warning there' },
  { id: 'provinces', name: 'Province names', moment: 'a fight, a plan or a warning there' },
  { id: 'buildings', name: 'Buildings', moment: 'at work, or the opponent’s' },
  { id: 'builds', name: 'Builds', moment: 'charges are still owed' },
  { id: 'recruits', name: 'Recruits', moment: 'the made unit has no room' },
  { id: 'empty', name: 'No charges “!”', moment: 'units there lack a charge' },
  { id: 'alarms', name: 'Overfull, hunger', moment: 'two seconds are left' },
  { id: 'memory', name: 'Last seen', moment: 'next to your land' },
];

export type Levels = Readonly<Record<SignId, Level>>;
const ALL: Levels = Object.fromEntries(SIGNS.map((s) => [s.id, 'always'])) as unknown as Levels;

export type ArrangementId = 'all' | 'core' | 'quiet' | 'bare';
export const ARRANGEMENTS: readonly { readonly id: ArrangementId; readonly name: string; readonly text: string; readonly levels: Levels }[] = [
  { id: 'all', name: 'All', text: 'Every sign, always.', levels: ALL },
  {
    id: 'core',
    name: 'Core',
    text: 'Held back: victory points of ordinary cities, chevrons away from the front, province names, “!” where no unit waits.',
    levels: { ...ALL, vp: 'moment', terrain: 'moment', provinces: 'moment', empty: 'moment' },
  },
  {
    id: 'quiet',
    name: 'Quiet',
    text: 'Also held back: every victory point, the names and the buildings of places where nothing happens.',
    levels: { ...ALL, vp: 'hover', terrain: 'moment', provinces: 'moment', empty: 'moment', names: 'moment', buildings: 'moment', memory: 'moment' },
  },
  {
    id: 'bare',
    name: 'Bare',
    text: 'Units, work and warnings. The room and the store are held back too: what players miss is one step further away.',
    levels: { ...ALL, vp: 'hover', terrain: 'hover', provinces: 'hover', names: 'moment', buildings: 'moment', empty: 'moment', store: 'hover', room: 'hover', memory: 'moment' },
  },
];

type View = SnapshotMsg['view'];

/** Appears and goes, ms: the class Quick of motion.md. */
const FADE_MS = 160;

class Signs {
  /** `false`: the client as it is, nothing is held back. */
  active = false;
  levels: Record<SignId, Level> = { ...ALL };
  way: Way = 'moment';
  /** The key of the second way is held. */
  key = false;
  hover: number | null = null;
  selected: number | null = null;
  still = false;
  private map: MapFile | null = null;
  private roads: number[][] = [];
  private view: View | null = null;
  private matters = new Map<SignId, Set<number>>();
  private readonly at = new Map<string, number>();
  /** Goes up with every change of a fade, for views that draw once per snapshot. */
  serial = 0;

  setMap(map: MapFile): void {
    this.map = map;
    this.roads = map.nodes.map(() => []);
    for (const e of map.edges) {
      this.roads[e.a]?.push(e.b);
      this.roads[e.b]?.push(e.a);
    }
    this.view = null;
  }

  see(view: View | null): void {
    if (view === null || view === this.view || this.map === null) return;
    this.view = view;
    const m = new Map<SignId, Set<number>>(SIGNS.map((s) => [s.id, new Set<number>()]));
    const add = (sign: SignId, id: number): void => void m.get(sign)?.add(id);
    const own = (id: number): boolean => view.nodes[id]?.owner === 0;
    const units = new Set<number>();
    const lacks = new Set<number>();
    for (const g of view.groups)
      if (g.location.kind === 'node') {
        units.add(g.location.node);
        if (g.charged < g.units) lacks.add(g.location.node);
      }
    const named = new Set<number>([...view.fights.flatMap((f) => (f.node === null ? [] : [f.node])), ...view.intents.flatMap((i) => (i.target === null ? [] : [i.target]))]);
    for (const n of view.nodes) {
      const here = this.map.nodes[n.id];
      const front = (this.roads[n.id] ?? []).some((x) => own(x) !== own(n.id));
      const warned = n.attrition_in !== null || n.starve_in !== null;
      if (units.has(n.id) && own(n.id)) add('room', n.id);
      if (front || n.building !== null || n.factory_build !== null) add('store', n.id);
      if ((here?.vp ?? 0) > 1) add('vp', n.id);
      if (front) add('terrain', n.id);
      if (named.has(n.id) || warned) {
        add('names', n.id);
        add('provinces', n.id);
      }
      if (!own(n.id) || (n.recruit_queue ?? 0) > 0) add('buildings', n.id);
      if ((n.building?.owed ?? 0) + (n.factory_build?.owed ?? 0) > 0) add('builds', n.id);
      if (n.recruit_waiting === true) add('recruits', n.id);
      if (lacks.has(n.id)) add('empty', n.id);
      if (Math.min(n.attrition_in ?? 99, n.starve_in ?? 99) <= 20) add('alarms', n.id);
      if (front) add('memory', n.id);
    }
    this.matters = m;
  }

  /** The own units of a city that fights: they stand out on the line-up and still take their places. `null`: no fight there. */
  fighting(id: number): number | null {
    const view = this.view;
    if (view === null || !view.fights.some((f) => f.node === id)) return null;
    return view.groups.filter((g) => g.location.kind === 'node' && g.location.node === id).reduce((n, g) => n + g.units, 0);
  }

  private want(sign: SignId, id: number): boolean {
    if (!this.active) return true;
    const level = this.levels[sign];
    if (level === 'always') return true;
    if (this.way === 'key') return this.key;
    return id === this.hover || id === this.selected || (level === 'moment' && this.matters.get(sign)?.has(id) === true);
  }

  /** A frame of `ms`: what appears or goes takes a step. */
  step(ms: number): void {
    if (this.map === null) return;
    const d = this.still || ms <= 0 ? 1 : ms / FADE_MS;
    for (const { id: sign } of SIGNS)
      for (const n of this.map.nodes) {
        const key = `${sign}:${String(n.id)}`;
        const to = this.want(sign, n.id) ? 1 : 0;
        const from = this.at.get(key);
        if (from === to) continue;
        const next = from === undefined ? to : to > from ? Math.min(to, from + d) : Math.max(to, from - d);
        this.at.set(key, next);
        this.serial++;
      }
  }

  /** How much of a sign is there now, 0 to 1. */
  show(sign: SignId, id: number): number {
    return easeSettle(this.at.get(`${sign}:${String(id)}`) ?? 1);
  }
}

export const signs = new Signs();
