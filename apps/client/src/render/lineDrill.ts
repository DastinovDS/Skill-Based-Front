/**
 * The places of one side in the line-up of a fight and the order in which it shoots (#1077, ui-style 84
 * and 85). A place is given without lengths: `x` across the front (0 is the middle), `row` from the
 * front (0) to the rear; where it is on the map is `lineGround.ts`.
 *
 * A unit keeps its place from the moment it joins until it falls or the fight ends: a shot or the plains
 * cost it half a helmet backwards on its own place, nobody closes up and nobody changes ranks. A rank
 * holds five; a further one stands in the gaps of the rank before it, so its units shoot between those
 * in front from where they are.
 *
 * Pure, no PixiJS, no rule of the game: the view says how many shoot, burn and fall (AGENTS.md 7.1);
 * which of the helmets does it is only drawn.
 */

/** A place of a line-up. */
export interface Place {
  readonly x: number;
  readonly row: number;
}

/** A place with the state of who stands there. */
export interface Slot extends Place {
  /** It has taken its small step forward: the next to shoot. */
  readonly up: boolean;
  /** Its charge is gone: half a helmet back. */
  readonly back: boolean;
}

/** What the drill keeps of a unit. */
export interface Trooper {
  readonly id: number;
}

/** How many units a rank holds. */
export const RANK = 5;

const placeKey = (p: Place): string => `${String(p.x)}/${String(p.row)}`;
const ORIGIN: Place = { x: 0, row: 0 };

export class Drill<U extends Trooper> {
  private members: U[] = [];
  private readonly places = new Map<U, Place>();
  /** Every place ever taken: the ground the line-up keeps, so nobody moves when a unit falls. */
  readonly ground: Place[] = [];
  private readonly empty = new Set<U>();
  private readonly bonus = new Map<U, number>();
  private ready: U | null = null;

  constructor(private readonly charged: (unit: U) => boolean) {}

  get units(): readonly U[] {
    return this.members;
  }

  /** New units take the free places nearest to the middle of the first rank, the charged ones first. */
  join(fresh: readonly U[]): void {
    if (fresh.length === 0) return;
    for (const u of fresh) if (!this.charged(u)) this.empty.add(u);
    const total = this.members.length + fresh.length;
    this.members.push(...fresh);
    const taken = new Set([...this.places.values()].map(placeKey));
    const free = this.ground.filter((p) => !taken.has(placeKey(p)));
    const first = this.ground[0];
    const shift =
      first === undefined ? ((Math.min(RANK, total) - 1) / 2) % 1 : Math.abs(first.x % 1);
    for (let row = 0; free.length < fresh.length; row++) {
      // The ranks stand in each other's gaps: one on 0, 1, 2, the next half a place aside.
      const off = (shift + row / 2) % 1;
      for (let k = 0; k < RANK && free.length < fresh.length; k++) {
        const near = off === 0 ? Math.ceil(k / 2) : Math.floor(k / 2) + 0.5;
        const place = { x: k % 2 === (off === 0 ? 1 : 0) ? -near : near, row };
        if (this.ground.some((p) => p.x === place.x && p.row === row)) continue;
        this.ground.push(place);
        free.push(place);
      }
    }
    free.sort((a, b) => a.row - b.row || Math.abs(a.x) - Math.abs(b.x) || a.x - b.x);
    [...fresh]
      .sort((a, b) => Number(this.charged(b)) - Number(this.charged(a)))
      .forEach((u, i) => this.places.set(u, free[i] ?? ORIGIN));
  }

  private placeOf(unit: U): Place {
    return this.places.get(unit) ?? ORIGIN;
  }

  slotOf(unit: U): Slot {
    const { x, row } = this.placeOf(unit);
    return { x, row, up: this.ready === unit, back: this.empty.has(unit) };
  }

  /** The charged units in the order in which they shoot: the first rank from left to right, then the next. */
  private line(): U[] {
    return this.members
      .filter(this.charged)
      .sort(
        (a, b) =>
          this.placeOf(a).row - this.placeOf(b).row || this.placeOf(a).x - this.placeOf(b).x,
      );
  }

  /** Hands out the `n` bonus shots of the side: to those who shoot first, one each while there are units. */
  carry(n: number): void {
    this.bonus.clear();
    const order = [...this.line(), ...this.members.filter((u) => !this.charged(u))];
    if (order.length === 0) return;
    for (let i = 0; i < n; i++) {
      const u = order[i % order.length];
      if (u !== undefined) this.bonus.set(u, this.bonusOf(u) + 1);
    }
  }

  bonusOf(unit: U): number {
    return this.bonus.get(unit) ?? 0;
  }

  bonusFired(unit: U): void {
    this.bonus.set(unit, Math.max(0, this.bonusOf(unit) - 1));
  }

  /** The unit the plains take the charge of: the last to shoot, without a bonus shot if there is one. */
  weakest(): U | undefined {
    const line = this.line();
    return line.filter((u) => this.bonusOf(u) === 0).at(-1) ?? line.at(-1);
  }

  /** Who shoots next: whoever has stepped forward, then who has a bonus shot, then the first of the line. */
  next(): U | undefined {
    if (this.ready !== null) return this.ready;
    const line = this.line();
    return [...line, ...this.members].find((u) => this.bonusOf(u) > 0) ?? line[0];
  }

  /** `unit` steps forward; `null`: nobody stands forward. */
  readied(unit: U | null): void {
    this.ready = unit;
  }

  /** `unit` has shot its charge or lost it. */
  spent(unit: U): void {
    this.empty.add(unit);
  }

  /** `unit` has a charge again (the view says so). */
  loaded(unit: U): void {
    this.empty.delete(unit);
  }

  /** Who falls to a shot of a unit at `x`: one without a charge, in the first rank, straight opposite. */
  victim(x: number): U | undefined {
    const rank = (u: U): readonly number[] => {
      const p = this.placeOf(u);
      return [Number(this.charged(u)), p.row, Math.abs(p.x - x), p.x, u.id];
    };
    return [...this.members].sort((a, b) => {
      const [p, q] = [rank(a), rank(b)];
      const i = p.findIndex((v, j) => v !== q[j]);
      return i < 0 ? 0 : (p[i] ?? 0) - (q[i] ?? 0);
    })[0];
  }

  remove(unit: U): void {
    this.members = this.members.filter((u) => u !== unit);
    this.bonus.delete(unit);
    this.places.delete(unit);
    this.empty.delete(unit);
    if (this.ready === unit) this.ready = null;
  }
}
