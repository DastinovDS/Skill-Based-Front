import { describe, expect, it } from 'vitest';
import { Drill, RANK, type Place } from './lineDrill.ts';

interface Man {
  readonly id: number;
  charged: boolean;
}

const men = (...charged: boolean[]): Man[] => charged.map((c, id) => ({ id, charged: c }));
const drillOf = (units: Man[]): Drill<Man> => {
  const drill = new Drill<Man>((u) => u.charged);
  drill.join(units);
  return drill;
};
const placeOf = (drill: Drill<Man>, unit: Man): Place => {
  const { x, row } = drill.slotOf(unit);
  return { x, row };
};
/** A unit by its number. */
const nth = (units: readonly Man[], i: number): Man => {
  const unit = units[i];
  if (unit === undefined) throw new Error(`no unit ${String(i)}`);
  return unit;
};

// ui-style 84 and 85; who fires and who falls: mechanics.md, "Combat" (bonus shots first, a shot
// without an answer kills an empty unit first).
describe('the ranks of a line-up', () => {
  it('stands symmetric about the axis, one helmet a place', () => {
    for (let n = 1; n <= RANK; n++) {
      const units = men(...Array<boolean>(n).fill(true));
      const drill = drillOf(units);
      const xs = units.map((u) => placeOf(drill, u).x).sort((a, b) => a - b);
      expect(new Set(xs).size).toBe(n);
      expect(xs.reduce((a, b) => a + b, 0)).toBeCloseTo(0);
      expect(units.every((u) => placeOf(drill, u).row === 0)).toBe(true);
    }
  });

  it('holds five a rank; the next rank stands in the gaps of the one before', () => {
    const units = men(...Array<boolean>(12).fill(true));
    const drill = drillOf(units);
    const rows = [0, 1, 2].map((row) =>
      units.map((u) => placeOf(drill, u)).filter((p) => p.row === row),
    );
    expect(rows.map((r) => r.length)).toEqual([5, 5, 2]);
    const front = new Set(rows[0]?.map((p) => p.x));
    expect(rows[1]?.every((p) => !front.has(p.x) && (p.x * 2) % 2 !== 0)).toBe(true);
  });

  it('keeps everybody in place when a unit falls and when others join', () => {
    const units = men(true, true, true, true);
    const drill = drillOf(units);
    const before = units.map((u) => placeOf(drill, u));
    const gap = before[1];
    drill.remove(nth(units, 1));
    const fresh = [
      { id: 10, charged: true },
      { id: 11, charged: true },
    ];
    drill.join(fresh);
    for (const i of [0, 2, 3]) expect(placeOf(drill, nth(units, i))).toEqual(before[i]);
    // The free place in the first rank is taken before a new one is opened.
    expect(fresh.map((u) => placeOf(drill, u))).toContainEqual(gap);
  });
});

describe('who shoots and who falls', () => {
  it('gives the bonus shots to those who shoot first, and they fire before a charge', () => {
    const units = men(false, true, true);
    const drill = drillOf(units);
    drill.carry(1);
    const first = drill.next();
    expect(first?.charged).toBe(true);
    expect(first && drill.bonusOf(first)).toBe(1);
    if (first !== undefined) drill.bonusFired(first);
    // Its charge is still there: it shoots on from the same place.
    expect(drill.next()).toBe(first);
  });

  it('has a side without a charge shoot its bonus shots only', () => {
    const units = men(false, false);
    const drill = drillOf(units);
    expect(drill.next()).toBeUndefined();
    drill.carry(1);
    expect(drill.next()).toBeDefined();
  });

  it('loses a unit without a charge first, straight opposite the shooter', () => {
    const units = men(true, false, false, true);
    const drill = drillOf(units);
    const empty = [nth(units, 1), nth(units, 2)];
    for (const target of empty) {
      expect(drill.victim(placeOf(drill, target).x)).toBe(target);
    }
    for (const u of empty) drill.remove(u);
    expect(drill.victim(0)?.charged).toBe(true);
  });

  it('burns on the plains the charge of a unit that carries no bonus shot', () => {
    const units = men(true, true, true);
    const drill = drillOf(units);
    drill.carry(2);
    const burned = drill.weakest();
    expect(burned !== undefined && drill.bonusOf(burned)).toBe(0);
  });

  it('steps forward to shoot and stands back once the charge is gone', () => {
    const [u] = men(true);
    if (u === undefined) return;
    const drill = drillOf([u]);
    drill.readied(u);
    expect(drill.slotOf(u)).toMatchObject({ up: true, back: false });
    drill.readied(null);
    drill.spent(u);
    expect(drill.slotOf(u)).toMatchObject({ up: false, back: true });
  });
});
