/**
 * The two settings of the map, `City names` and `City capacity`. Both are on by default. With one off, the
 * place under the pointer or selected still shows it, and so does a place the game speaks of now: an
 * overfull city keeps its capacity, a city in an alert strip keeps its name.
 */
import type { SnapshotMsg } from '@client/protocol.gen.ts';
import { easeSettle } from '@client/theme/tokens.ts';

export type SettingId = 'names' | 'room';
export const SETTINGS: readonly { readonly id: SettingId; readonly name: string }[] = [
  { id: 'names', name: 'City names' },
  { id: 'room', name: 'City capacity' },
];

type View = SnapshotMsg['view'];

/** Appears and goes, ms: the class Quick of motion.md. */
const FADE_MS = 160;

class Signs {
  /** `false`: the client as it is, there are no settings. */
  active = false;
  readonly on: Record<SettingId, boolean> = { names: true, room: true };
  hover: number | null = null;
  selected: number | null = null;
  still = false;
  private count = 0;
  private view: View | null = null;
  private spoken: Record<SettingId, ReadonlySet<number>> = { names: new Set(), room: new Set() };
  private readonly at = new Map<string, number>();

  setMap(count: number): void {
    this.count = count;
    this.view = null;
  }

  see(view: View | null): void {
    if (view === null || view === this.view) return;
    this.view = view;
    const own = (id: number): boolean => view.nodes[id]?.owner === 0;
    const over = view.nodes.filter((n) => n.attrition_in !== null || n.grace_left !== null).map((n) => n.id);
    // The strips of the client: an enemy plan against an own city, a city over its capacity.
    const coming = view.intents.flatMap((i) => (i.owner !== 0 && i.target !== null && own(i.target) ? [i.target] : []));
    this.spoken = { names: new Set([...over, ...coming]), room: new Set(over) };
  }

  /** The own units of a city that fights: they stand out on the line-up and still take their places. `null`: no fight there. */
  fighting(id: number): number | null {
    const view = this.view;
    if (view === null || !view.fights.some((f) => f.node === id)) return null;
    return view.groups.filter((g) => g.location.kind === 'node' && g.location.node === id).reduce((n, g) => n + g.units, 0);
  }

  private want(sign: SettingId, id: number): boolean {
    return !this.active || this.on[sign] || id === this.hover || id === this.selected || this.spoken[sign].has(id);
  }

  /** A frame of `ms`: what appears or goes takes a step. */
  step(ms: number): void {
    const d = this.still || ms <= 0 ? 1 : ms / FADE_MS;
    for (const { id: sign } of SETTINGS)
      for (let n = 0; n < this.count; n++) {
        const key = `${sign}:${String(n)}`;
        const to = this.want(sign, n) ? 1 : 0;
        const from = this.at.get(key);
        if (from === to) continue;
        this.at.set(key, from === undefined ? to : to > from ? Math.min(to, from + d) : Math.max(to, from - d));
      }
  }

  /** How much of a sign is there now, 0 to 1. */
  show(sign: SettingId, id: number): number {
    return easeSettle(this.at.get(`${sign}:${String(id)}`) ?? 1);
  }
}

export const signs = new Signs();
