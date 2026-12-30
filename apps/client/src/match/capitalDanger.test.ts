import { describe, expect, it } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import { film } from '../dev/films.ts';
import type { EdgeView, MapFile, PlayerId, View } from '../protocol.gen.ts';
import { capitalDanger, capitalNode, dangerFrom } from './capitalDanger.ts';

const map = ridgeJson as unknown as MapFile;
const CAPITAL = capitalNode(map, 0) as number;
const road = map.edges.find((e) => e.a === CAPITAL || e.b === CAPITAL) as MapFile['edges'][number];
const NEXT = road.a === CAPITAL ? road.b : road.a;
const elsewhere = map.edges.find(
  (e) => e.a !== CAPITAL && e.b !== CAPITAL,
) as MapFile['edges'][number];

/** A quiet view of a recorded match: nobody fights, plans or is seen on a road. */
const calm: View = (() => {
  const { view } = film('capital_story').snapshot(0);
  return {
    ...view,
    fights: [],
    intents: [],
    edges: view.edges.map((e) => ({ ...e, enemy_groups: [] })),
  };
})();
type Fight = View['fights'][number];
const fight = (over: Partial<Fight>): Fight => ({
  ...(film('capital_story').snapshot(2590).view.fights[0] as Fight),
  node: null,
  edge: null,
  ...over,
});
type Intent = View['intents'][number];
const plan = (over: Partial<Intent>): Intent => ({
  id: 'a',
  owner: 1,
  kind: 'planned_move',
  origin: 20,
  target: CAPITAL,
  created_tick: 1,
  ...over,
});
type Figure = NonNullable<EdgeView['enemy_groups']>[number];
const walker = (edge: number, toCapital: boolean): View => ({
  ...calm,
  edges: calm.edges.map((e, i) =>
    i === edge
      ? {
          ...e,
          enemy_groups: [
            {
              id: 'f',
              pos: 500,
              toward_b: (road.b === CAPITAL) === toCapital,
            } as unknown as Figure,
          ],
        }
      : e,
  ),
});

// The table of #1089 (ui-style 89), row by row.
describe('capitalDanger', () => {
  const of = (view: View, me: PlayerId = 0) => capitalDanger(view, map, me);

  it('is none in a quiet match', () => {
    expect(of(calm)).toBe('none');
  });

  it('is fighting as long as there is a fight in the capital', () => {
    expect(of({ ...calm, fights: [fight({ node: CAPITAL })] })).toBe('fighting');
    expect(of({ ...calm, fights: [fight({ node: NEXT })] })).toBe('none');
  });

  it('is coming with a visible enemy on a road to it, walking to it', () => {
    expect(of(walker(road.id, true))).toBe('coming');
    // It goes away, or it is on another road: nobody comes to the capital.
    expect(of(walker(road.id, false))).toBe('none');
    expect(of(walker(elsewhere.id, true))).toBe('none');
  });

  it('is coming with a planned enemy order at it, not with one at another city or an own one', () => {
    expect(of({ ...calm, intents: [plan({})] })).toBe('coming');
    expect(of({ ...calm, intents: [plan({ target: NEXT })] })).toBe('none');
    expect(of({ ...calm, intents: [plan({ owner: 0 })] })).toBe('none');
  });

  it('is coming with a fight on a road that ends at it', () => {
    expect(of({ ...calm, fights: [fight({ edge: road.id })] })).toBe('coming');
    expect(of({ ...calm, fights: [fight({ edge: elsewhere.id })] })).toBe('none');
  });

  it('is fighting when both are true', () => {
    expect(of({ ...calm, intents: [plan({})], fights: [fight({ node: CAPITAL })] })).toBe(
      'fighting',
    );
  });

  it('is none with an enemy that only stands next to it', () => {
    const nodes = calm.nodes.map((n, i) =>
      i === NEXT ? { ...n, owner: 1 as const, enemy: { mode: 'attack' } as never } : n,
    );
    expect(of({ ...calm, nodes })).toBe('none');
  });

  it('is none once the capital is lost', () => {
    const nodes = calm.nodes.map((n, i) => (i === CAPITAL ? { ...n, owner: 1 as const } : n));
    expect(of({ ...calm, nodes, intents: [plan({})] })).toBe('none');
  });

  it("finds the enemy's walk among the groups of a replay that shows both sides", () => {
    const own = calm.groups[0];
    if (own === undefined) throw new Error('no group');
    const view: View = {
      ...calm,
      groups: [
        {
          ...own,
          id: 'x',
          location: { kind: 'edge', edge: road.id, pos: 500 } as unknown as typeof own.location,
          order: { path: [CAPITAL] } as unknown as typeof own.order,
        },
      ],
    };
    expect(capitalDanger(view, map, 0, new Map([['x', 1]]))).toBe('coming');
    expect(capitalDanger(view, map, 0, new Map([['x', 0]]))).toBe('none');
  });
});

describe('dangerFrom', () => {
  it('names the far ends of the roads they come by and the places their plans start at', () => {
    const view = { ...walker(road.id, true), intents: [plan({})] };
    expect(dangerFrom(view, map, 0)).toEqual([NEXT, 20].sort((a, b) => a - b));
    expect(dangerFrom(calm, map, 0)).toEqual([]);
  });
});
