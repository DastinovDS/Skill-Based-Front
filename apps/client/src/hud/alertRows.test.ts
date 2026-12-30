import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, setLocale } from '../i18n/index.ts';
import type { IncomingAlert } from '../match/incoming.ts';
import type { OverflowAlert } from '../match/overflow.ts';
import { alertRows, alertRowText } from './alertRows.ts';
import type { NodeNamer } from './nodeName.ts';

const names: NodeNamer = (id) => `Place${String(id)}`;

const overflow = (node: number, over: Partial<OverflowAlert> = {}): OverflowAlert => ({
  kind: 'overflow',
  node,
  units: 6,
  capacity: 4,
  attritionIn: 24,
  graceLeft: null,
  ...over,
});
const incoming = (node: number, over: Partial<IncomingAlert> = {}): IncomingAlert => ({
  kind: 'incoming',
  node,
  count: 1,
  ...over,
});

describe('alertRows', () => {
  const initial = getLocale();
  afterEach(() => {
    setLocale(initial);
  });

  it('has one row per kind: overcrowding first, then the attacks', () => {
    const rows = alertRows([overflow(7), overflow(9)], [incoming(3), incoming(4, { count: 2 })]);
    expect(rows.map((r) => r.kind)).toEqual(['overflow', 'incoming']);
    expect(rows[0]).toMatchObject({ cities: 2 });
    expect(rows[1]).toMatchObject({ cities: 2, orders: 3 });
  });

  it('has no rows without alerts', () => {
    expect(alertRows([], [])).toEqual([]);
  });

  it('writes the overcrowding row of one city like ui-style 12.3', () => {
    setLocale('en');
    const [row] = alertRows([overflow(7)], []);
    if (row === undefined) throw new Error('no row');
    expect(alertRowText(row, 10, names)).toBe(
      'Place7 is overcrowded: 6 of 4. a unit is lost in 2.4 s',
    );
  });

  it('shows the grace instead of the loss while it lasts', () => {
    setLocale('en');
    const [row] = alertRows([overflow(7, { attritionIn: null, graceLeft: 30 })], []);
    if (row === undefined) throw new Error('no row');
    expect(alertRowText(row, 10, names)).toBe('Place7 is overcrowded: 6 of 4. grace 3.0 s');
  });

  it('folds several cities into one line with the count and the nearest one', () => {
    setLocale('en');
    const [row] = alertRows([overflow(7), overflow(9, { attritionIn: 50 })], []);
    if (row === undefined) throw new Error('no row');
    expect(alertRowText(row, 10, names)).toBe(
      'Overcrowded cities: 2. Nearest, Place7: a unit is lost in 2.4 s',
    );
  });

  // An intent stands while the plan waits and after it has left (DEC-17): the text must hold for both.
  it('writes the incoming rows without a word on when they leave', () => {
    setLocale('en');
    const [row] = alertRows([], [incoming(3, { count: 2 })]);
    if (row === undefined) throw new Error('no row');
    expect(alertRowText(row, 10, names)).toBe('They are coming for Place3 (orders: 2)');
    const [many] = alertRows([], [incoming(3), incoming(5)]);
    if (many === undefined) throw new Error('no row');
    expect(alertRowText(many, 10, names)).toBe('They are coming for 2 cities, Place3 among them');
  });

  // #1089: the strip says in words what the broken and the whole sign mean.
  it('names the capital first, says what it is in, and counts the other cities', () => {
    setLocale('en');
    const others = [incoming(3), incoming(8, { count: 2 })];
    const rows = alertRows([overflow(7)], others, { node: 8, danger: 'coming' });
    expect(rows.map((r) => r.kind)).toEqual(['capital', 'overflow']);
    expect(rows[0]).toMatchObject({ cities: 2, orders: 2 });
    const text = (danger: 'coming' | 'fighting', list: IncomingAlert[]): string => {
      const [row] = alertRows([], list, { node: 8, danger });
      return row === undefined ? '' : alertRowText(row, 10, names);
    };
    expect(text('coming', others)).toBe(
      'Your capital Place8 is in danger: the enemy is coming. Other cities the enemy is coming for: 1',
    );
    expect(text('fighting', [])).toBe('Your capital Place8 is in danger: fighting');
  });
});
