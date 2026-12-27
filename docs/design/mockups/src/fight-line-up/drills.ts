/**
 * The places of a side in the line-up and the order in which it shoots. A place is given without any
 * lengths: `x` across the front (0 is the middle), `row` from the front (0) to the rear. Where a place is
 * on the map is `ground.ts`.
 *
 * Round 3: a unit keeps its place from the moment it joins until it falls or the fight ends. A shot or
 * the plains cost it only half a helmet backwards, on its own place; nobody closes up and nobody
 * changes ranks. The first rank holds five; a second (a third) one stands in the gaps of the rank before
 * it, so its units shoot between those in front from where they are.
 */
import type { Unit } from './story.ts';

export interface Slot {
  readonly x: number;
  readonly row: number;
  /** It has taken its small step forward: the next to shoot. */
  readonly up: boolean;
  /** Its charge is gone: half a helmet back. */
  readonly back: boolean;
}

interface Place {
  readonly x: number;
  readonly row: number;
}

type Test = (u: Unit) => boolean;

/** How many units the first rank holds. */
export const RANK = 5;

export class Drill {
  units: Unit[] = [];
  private readonly places = new Map<Unit, Place>();
  /** Every place that was ever taken: the ground the line-up keeps. */
  readonly ground: Place[] = [];
  private readonly empty = new Set<Unit>();
  private readonly ups = new Map<Unit, number>();
  private ready: Unit | null = null;

  /** New units take free places (of the fallen first), those with a charge the best ones. */
  join(fresh: readonly Unit[], charged: Test): void {
    if (fresh.length === 0) return;
    const sorted = [...fresh].sort((a, b) => Number(charged(b)) - Number(charged(a)));
    for (const u of fresh) if (!charged(u)) this.empty.add(u);
    const total = this.units.length + fresh.length;
    this.units.push(...fresh);
    const taken = new Set([...this.places.values()].map((p) => `${String(p.x)}/${String(p.row)}`));
    const free: Place[] = this.ground.filter((p) => !taken.has(`${String(p.x)}/${String(p.row)}`));
    const first = this.ground.length === 0;
    const shift = first ? ((Math.min(RANK, total) - 1) / 2) % 1 : Math.abs((this.ground[0]?.x ?? 0) % 1);
    for (let row = 0; free.length < fresh.length; row++) {
      // The ranks stand in each other's gaps: the first on 0, 1, 2 (or on halves), the next half a place off.
      const off = (shift + row / 2) % 1;
      for (let k = 0; k < RANK && free.length < fresh.length; k++) {
        const near = off === 0 ? Math.ceil(k / 2) : Math.floor(k / 2) + 0.5;
        const x = k % 2 === (off === 0 ? 1 : 0) ? -near : near;
        if (this.ground.some((p) => p.x === x && p.row === row)) continue;
        const place = { x, row };
        this.ground.push(place);
        free.push(place);
      }
    }
    free.sort((a, b) => a.row - b.row || Math.abs(a.x) - Math.abs(b.x) || a.x - b.x);
    // The best places by rank and nearness to the middle; then everybody in one rank stands as they came.
    sorted.forEach((u, i) => this.places.set(u, free[i] as Place));
  }

  slotOf(u: Unit): Slot {
    const p = this.places.get(u) ?? { x: 0, row: 0 };
    return { ...p, up: this.ready === u, back: this.empty.has(u) };
  }

  /** The charged units in the order in which they shoot: the first rank from left to right, then the next. */
  private line(charged: Test): Unit[] {
    const at = (u: Unit): Place => this.places.get(u) ?? { x: 0, row: 0 };
    return this.units.filter(charged).sort((a, b) => at(a).row - at(b).row || at(a).x - at(b).x);
  }

  /** Who carries the `n` bonus shots of the side: those who shoot first, one each while there are units. */
  carry(n: number, charged: Test): ReadonlyMap<Unit, number> {
    this.ups.clear();
    const order = [...this.line(charged), ...this.units.filter((u) => !charged(u))];
    for (let left = n; left > 0 && order.length > 0; ) {
      for (const u of order) {
        this.ups.set(u, (this.ups.get(u) ?? 0) + 1);
        if (--left === 0) break;
      }
    }
    return this.ups;
  }

  /** The unit the plains take the charge of: the last to shoot, without a bonus shot if there is one. */
  weak(charged: Test, down: Test): Unit | undefined {
    const line = this.line(charged).filter((u) => !down(u));
    return line.filter((u) => (this.ups.get(u) ?? 0) === 0).at(-1) ?? line.at(-1);
  }

  next(charged: Test, down: Test): Unit | undefined {
    if (this.ready !== null) return this.ready;
    const line = this.line(charged);
    const bonus = [...line, ...this.units].find((u) => (this.ups.get(u) ?? 0) > 0);
    return bonus ?? line.find((u) => !down(u));
  }

  readied(u: Unit | null): void {
    this.ready = u;
  }

  bonusFired(u: Unit): void {
    this.ups.set(u, Math.max(0, (this.ups.get(u) ?? 1) - 1));
  }

  /** `u` has shot its charge or lost it. */
  spent(u: Unit): void {
    this.empty.add(u);
  }

  /** Who falls to a shot of a unit at `x`: one without a charge, in the first rank, straight opposite. */
  victim(x: number, charged: Test): Unit | undefined {
    const rank = (u: Unit): [number, number, number, number] => {
      const p = this.places.get(u) ?? { x: 0, row: 0 };
      return [Number(charged(u)), p.row, Math.abs(p.x - x), p.x];
    };
    return [...this.units].sort((a, b) => {
      const p = rank(a);
      const q = rank(b);
      for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return (p[i] as number) - (q[i] as number);
      return a.id - b.id;
    })[0];
  }

  remove(u: Unit): void {
    this.units = this.units.filter((x) => x !== u);
    this.ups.delete(u);
    this.places.delete(u);
    this.empty.delete(u);
    if (this.ready === u) this.ready = null;
  }
}
