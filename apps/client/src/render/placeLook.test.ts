import { describe, expect, it } from 'vitest';
import type { NodeView } from '../protocol.gen.ts';
import { placeLook, type PlaceUnits } from './placeLook.ts';

const ME = 0;
const CLOCKS = { attritionTicks: 30, starveTicks: 100 };
const SHOWN = { radius: 17, color: 1, stock: 0, room: 3, short: false };
const place = { kind: 'city_large', capital_of: null, vp: 2 } as const;
const standing: PlaceUnits = { own: 0, helmet: true, fighting: false };

function node(change: Partial<NodeView>): NodeView {
  return {
    id: 1,
    owner: ME,
    capacity: 10,
    detail: 'full',
    seen: null,
    terrain_mark: null,
    attrition_in: null,
    grace_left: null,
    starve_in: null,
    ...change,
  } as unknown as NodeView;
}

const look = (change: Partial<NodeView>, at: Partial<PlaceUnits> = {}, where = place) =>
  placeLook(where, node(change), ME, { ...standing, ...at }, SHOWN, CLOCKS);

describe('placeLook: what a place shows, from one snapshot', () => {
  it('counts the own units, in a fight too', () => {
    expect(look({}, { own: 5 })).toMatchObject({ side: 'own', units: 5, over: null });
    expect(look({}, { own: 5, helmet: false, fighting: true }).units).toBe(5);
  });

  it('knows nothing of the units of a foreign place in the fog', () => {
    expect(look({ owner: 1, detail: 'fog' }, { helmet: false })).toMatchObject({
      side: 'enemy',
      units: null,
      span: null,
    });
    expect(look({ owner: null, detail: 'fog' }, { helmet: false }).side).toBe('nobody');
  });

  it('two of twelve are too many for ten: the last block empties over 3 s', () => {
    expect(look({ attrition_in: 30 }, { own: 12 }).over).toEqual({ n: 2, left: 1 });
    expect(look({ attrition_in: 15 }, { own: 12 }).over).toEqual({ n: 2, left: 0.5 });
  });

  it('in the safe seconds after a capture none is lost yet', () => {
    expect(look({ grace_left: 40 }, { own: 12 }).over).toEqual({ n: 2, left: null });
  });

  it('without a countdown the units too many are still told, none of them on its way out', () => {
    expect(look({}, { own: 12, helmet: false, fighting: true }).over).toEqual({ n: 2, left: null });
  });

  it('a city that is only full loses nothing', () => {
    expect(look({ attrition_in: null }, { own: 10 }).over).toBeNull();
  });

  it('hunger is the share of the wait for the next loss', () => {
    expect(look({ starve_in: 25 }, { own: 2 }).hunger).toBe(0.25);
    expect(look({}, { own: 2 }).hunger).toBeNull();
  });

  it('the ground is a sign only while a helmet stands there', () => {
    expect(look({ terrain_mark: -1 }, { own: 2 }).ground).toBe(-1);
    expect(look({ terrain_mark: -1 }, { helmet: false }).ground).toBe(0);
  });

  it('tells a capital and a province from a city', () => {
    expect(look({}).kind).toBe('city');
    const capital = { kind: 'capital', capital_of: 1, vp: 1 } as const;
    const province = { kind: 'province', capital_of: null, vp: 0 } as const;
    expect(placeLook(capital, node({}), ME, standing, SHOWN, CLOCKS).kind).toBe('capital');
    expect(placeLook(province, node({}), ME, standing, SHOWN, CLOCKS).kind).toBe('province');
  });
});
