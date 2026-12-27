/**
 * The drills: which unit of a side stands where, who shoots next, where the shooter goes. A slot is a
 * place in the line-up without any lengths: `x` across the front (0 is the middle), `row` from the
 * front (0) to the rear. Where a slot is on the map is `ground.ts`.
 *
 * Common to all: who can still shoot stands in front, the empty ones behind; the bonus shots are
 * carried by those who shoot first; the charge the plains take is at the unit that would shoot last.
 */
import type { Unit } from './story.ts';

export interface Slot {
  readonly x: number;
  readonly row: number;
  /** It has stepped forward: the next to shoot. */
  readonly up: boolean;
  /** It stands between the two sides (Duel). */
  readonly duel: boolean;
}

type Test = (u: Unit) => boolean;

export abstract class Drill {
  units: Unit[] = [];
  protected ready: Unit | null = null;
  protected readonly ups = new Map<Unit, number>();
  private dirty = false;

  abstract slotOf(u: Unit): Slot;
  /** Gives every unit its place anew: at the contact and when somebody comes. */
  protected abstract form(charged: Test): void;
  /** The charged units in the order in which they shoot. */
  protected abstract line(charged: Test): Unit[];
  /** `u` has shot its charge or lost it (`null`: only close up). */
  abstract spent(u: Unit | null, charged: Test): void;
  abstract victim(by: Unit, charged: Test): Unit | undefined;
  protected abstract take(u: Unit): void;
  abstract get width(): number;
  abstract get depth(): number;

  /** How many bonus shots one unit may carry before the next one gets some. */
  protected readonly load: number = 1;

  join(fresh: readonly Unit[], _charged: Test): void {
    this.units.push(...fresh);
    this.dirty = this.dirty || fresh.length > 0;
  }

  open(charged: Test): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.ready = null;
    this.form(charged);
    this.now = charged;
  }

  private now: Test = () => true;

  /** Who carries the `n` bonus shots of the side. */
  carry(n: number): ReadonlyMap<Unit, number> {
    this.ups.clear();
    const order = [...this.line(this.now), ...this.units.filter((u) => !this.now(u))];
    let left = n;
    while (left > 0 && order.length > 0) {
      for (const u of order) {
        const more = Math.min(left, this.load);
        this.ups.set(u, (this.ups.get(u) ?? 0) + more);
        left -= more;
        if (left === 0) break;
      }
    }
    return this.ups;
  }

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

  remove(u: Unit): void {
    this.units = this.units.filter((x) => x !== u);
    this.ups.delete(u);
    if (this.ready === u) this.ready = null;
    this.take(u);
  }

  /** Front to rear, for the walk into the city. */
  inOrder(charged: Test): Unit[] {
    const line = this.line(charged);
    return [...line, ...this.units.filter((u) => !line.includes(u))];
  }
}

/** Ranks of up to five. Everybody has a file of his own: forward he can shoot, back he is spent. */
export class RankDrill extends Drill {
  /** The files from left to right, each from the front to the rear. */
  private files: Unit[][] = [];
  private shots: number[] = [];
  private test: Test = () => true;

  get width(): number {
    return this.files.length;
  }

  get depth(): number {
    return Math.max(0, ...this.files.map((f) => Math.max(...this.rows(f), 0)));
  }

  private rows(file: readonly Unit[]): number[] {
    let r = 0;
    return file.map((u) => {
      const row = this.test(u) ? r : Math.max(1, r);
      r = row + 1;
      return row;
    });
  }

  private fileOf(u: Unit): number {
    return this.files.findIndex((f) => f.includes(u));
  }

  slotOf(u: Unit): Slot {
    const i = this.fileOf(u);
    const file = this.files[i] ?? [];
    return {
      x: i - (this.files.length - 1) / 2,
      row: this.rows(file)[file.indexOf(u)] ?? 0,
      up: this.ready === u,
      duel: false,
    };
  }

  protected form(charged: Test): void {
    this.test = (u) => this.charges.get(u) ?? charged(u);
    const before = (u: Unit): number => {
      const i = this.fileOf(u);
      return i < 0 ? 99 : i - (this.files.length - 1) / 2;
    };
    const byPlace = (list: Unit[]): Unit[] => [...list].sort((a, b) => before(a) - before(b));
    const full = byPlace(this.units.filter(charged));
    const empty = byPlace(this.units.filter((u) => !charged(u)));
    const n = Math.min(5, this.units.length);
    const files: Unit[][] = Array.from({ length: n }, () => []);
    for (let at = 0; at < full.length; at += n) {
      const rank = full.slice(at, at + n);
      const first = Math.floor((n - rank.length) / 2);
      rank.forEach((u, k) => files[first + k]?.push(u));
    }
    const mid = (n - 1) / 2;
    for (const u of empty) {
      const least = Math.min(...files.map((f) => f.length));
      const open = files.map((f, i) => ({ f, i })).filter(({ f }) => f.length === least);
      open.sort((a, b) => Math.abs(b.i - mid) - Math.abs(a.i - mid) || a.i - b.i);
      open[0]?.f.push(u);
    }
    this.files = files;
    this.shots = files.map(() => 0);
    this.charges.clear();
  }

  /** Units that have just lost their charge: known here before the story's list says so. */
  private readonly charges = new Map<Unit, boolean>();

  protected line(charged: Test): Unit[] {
    const out: { u: Unit; row: number; turn: number; i: number }[] = [];
    this.files.forEach((f, i) => {
      f.filter(charged).forEach((u, row) => out.push({ u, row, turn: this.shots[i] ?? 0, i }));
    });
    return out.sort((a, b) => a.turn + a.row - (b.turn + b.row) || a.i - b.i).map((x) => x.u);
  }

  spent(u: Unit | null, _charged: Test): void {
    if (u === null) return;
    this.charges.set(u, false);
    const i = this.fileOf(u);
    const file = this.files[i];
    if (file === undefined) return;
    this.shots[i] = (this.shots[i] ?? 0) + 1;
    this.files[i] = [...file.filter((x) => x !== u && this.test(x)), ...file.filter((x) => x !== u && !this.test(x)), u];
  }

  victim(by: Unit, _charged: Test): Unit | undefined {
    void by;
    const list = this.units.map((u) => ({ u, s: this.slotOf(u) }));
    list.sort((a, b) => a.s.row - b.s.row || a.s.x - b.s.x);
    return list[0]?.u;
  }

  protected take(u: Unit): void {
    this.files = this.files.map((f) => f.filter((x) => x !== u));
  }
}

/** One behind the other on the road; the first shoots and goes round to the end. */
export class ColumnDrill extends Drill {
  private lanes: Unit[][] = [];
  private turn: number[] = [];
  protected override readonly load = 3;

  get width(): number {
    return this.lanes.length;
  }

  get depth(): number {
    return Math.max(0, ...this.lanes.map((l) => l.length - 1));
  }

  slotOf(u: Unit): Slot {
    const i = this.lanes.findIndex((l) => l.includes(u));
    return {
      x: i - (this.lanes.length - 1) / 2,
      row: this.lanes[i]?.indexOf(u) ?? 0,
      up: this.ready === u,
      duel: false,
    };
  }

  protected form(charged: Test): void {
    const old = this.lanes.flat();
    const known = (u: Unit): number => (old.includes(u) ? old.indexOf(u) : 99);
    const sorted = [...this.units].sort((a, b) => Number(charged(b)) - Number(charged(a)) || known(a) - known(b));
    const n = this.units.length > 5 ? 2 : 1;
    this.lanes = Array.from({ length: n }, (_, i) => sorted.filter((_u, k) => k % n === i));
    this.turn = this.lanes.map(() => 0);
  }

  protected line(charged: Test): Unit[] {
    const out: { u: Unit; k: number; i: number }[] = [];
    this.lanes.forEach((l, i) => {
      l.filter(charged).forEach((u, k) => out.push({ u, k: k + (this.turn[i] ?? 0), i }));
    });
    return out.sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.u);
  }

  spent(u: Unit | null, charged: Test): void {
    if (u === null) return;
    const i = this.lanes.findIndex((l) => l.includes(u));
    const lane = this.lanes[i];
    if (lane === undefined) return;
    const rest = lane.filter((x) => x !== u);
    // The one the plains weakened is the last with a charge: it stays where it is.
    if (lane.indexOf(u) > 0 && !rest.slice(lane.indexOf(u)).some(charged)) return;
    this.turn[i] = (this.turn[i] ?? 0) + 1;
    this.lanes[i] = [...rest, u];
  }

  victim(_by: Unit, _charged: Test): Unit | undefined {
    const fronts = this.lanes.filter((l) => l.length > 0).sort((a, b) => b.length - a.length);
    return fronts[0]?.[0];
  }

  protected take(u: Unit): void {
    this.lanes = this.lanes.map((l) => l.filter((x) => x !== u));
  }
}

/** A close block; the two who shoot step out between the sides and come back to the rear of it. */
export class DuelDrill extends Drill {
  private seats: (Unit | null)[] = [];
  private cols = 1;

  get width(): number {
    return this.cols;
  }

  get depth(): number {
    return Math.max(0, Math.ceil(this.seats.length / this.cols) - 1);
  }

  private rowSize(row: number): number {
    return Math.min(this.cols, this.seats.length - row * this.cols);
  }

  slotOf(u: Unit): Slot {
    const i = this.seats.indexOf(u);
    const row = Math.floor(i / this.cols);
    const n = this.rowSize(row);
    return { x: (i % this.cols) - (n - 1) / 2, row, up: this.ready === u, duel: this.ready === u };
  }

  protected form(charged: Test): void {
    const known = (u: Unit): number => (this.seats.includes(u) ? this.seats.indexOf(u) : 99);
    const n = this.units.length;
    this.seats = [...this.units].sort((a, b) => Number(charged(b)) - Number(charged(a)) || known(a) - known(b));
    this.cols = n <= 3 ? n : n === 4 ? 2 : n <= 9 ? 3 : 4;
    if (n <= 3) this.cols = Math.min(n, 3);
  }

  protected line(charged: Test): Unit[] {
    return this.seats.filter((u): u is Unit => u !== null && charged(u));
  }

  spent(u: Unit | null, charged: Test): void {
    if (u === null) return;
    const i = this.seats.indexOf(u);
    // The last one with a charge comes forward into the free place, the empty one takes the place behind.
    for (let k = this.seats.length - 1; k > i; k--) {
      const other = this.seats[k];
      if (other === null || other === undefined || !charged(other) || Math.floor(k / this.cols) === Math.floor(i / this.cols)) continue;
      this.seats[k] = u;
      this.seats[i] = other;
      return;
    }
  }

  victim(_by: Unit, _charged: Test): Unit | undefined {
    return this.seats.find((u): u is Unit => u !== null);
  }

  protected take(u: Unit): void {
    this.seats = this.seats.map((x) => (x === u ? null : x));
  }
}
