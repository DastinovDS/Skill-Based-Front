import { describe, expect, it } from 'vitest';
import { cityRadius } from './cityLayout.ts';
import {
  edgeLines,
  edgeRadius,
  figureCounts,
  figureText,
  footOf,
  laurelAt,
  linkAt,
  plateWidth,
  shieldAt,
  starAt,
  storeRow,
  storeSize,
  surplusBlocks,
  type PlaceLook,
} from './placeLayout.ts';
import { FIGURE, PROVINCE } from './style.ts';

// ui-style 93, G "Foot" (#1107): the expected values are the ones of the section.
const CITY: PlaceLook = {
  kind: 'city',
  side: 'own',
  radius: cityRadius(6),
  capacity: 6,
  units: 0,
  span: null,
  helmet: false,
  color: 0,
  stock: 0,
  room: 3,
  short: false,
  vp: 1,
  ground: 0,
  over: null,
  hunger: null,
  fighting: false,
};
const province = { kind: 'province', radius: PROVINCE.radius, capacity: 3 } as const;
const ZOOMS = [0.4, 1, 2.5];

describe('figureText: what the foot of a place says', () => {
  it.each([
    ['an empty own city', { units: 0 }, '0/6'],
    ['a known count', { units: 5, capacity: 8 }, '5/8'],
    ["a foreign or nobody's city", { side: 'enemy', units: null, capacity: 8 }, '/8'],
    ['a range', { ...province, units: null, span: '1-2' }, '1-2/3'],
    ['an overfull city', { units: 12, capacity: 10 }, '12/10'],
    ['a province with units', { ...province, units: 2 }, '2/3'],
  ] as const)('%s', (_, change, text) => {
    expect(figureText({ ...CITY, ...change })).toBe(text);
  });

  it('without the room only a range is shorter: it stands there alone (#1156)', () => {
    expect(figureText({ ...CITY, units: null, span: '3-5' }, false)).toBe('3-5');
    expect(figureText({ ...CITY, units: 5, capacity: 8 }, false)).toBe('5/8');
  });

  it('a province without units says nothing', () => {
    expect(figureText({ ...CITY, ...province, units: 0 })).toBeNull();
    expect(figureText({ ...CITY, ...province, side: 'enemy', units: null })).toBeNull();
  });

  it('takes the number from the helmet only when it says how many stand there', () => {
    expect(figureCounts({ ...CITY, units: 5 })).toBe(true);
    expect(figureCounts({ ...CITY, units: null, span: '1-2' })).toBe(true);
    expect(figureCounts({ ...CITY, side: 'enemy', units: null })).toBe(false);
  });
});

describe('edgeLines: the owner is a shape, not only a colour', () => {
  it("own one firm line, the opponent's two thin ones, nobody's one thin one", () => {
    const own = edgeLines(CITY, 1).lines;
    const enemy = edgeLines({ ...CITY, side: 'enemy' }, 1).lines;
    const nobody = edgeLines({ ...CITY, side: 'nobody' }, 1).lines;
    expect([own.length, enemy.length, nobody.length]).toEqual([1, 2, 1]);
    const firm = own[0]?.width ?? 0;
    for (const line of [...enemy, ...nobody]) expect(line.width).toBeLessThan(firm);
  });

  it('is smaller and thinner round a province', () => {
    const small = { ...CITY, ...province };
    expect(edgeRadius(small.radius, 1)).toBeLessThan(edgeRadius(CITY.radius, 1));
    expect(edgeLines(small, 1).lines[0]?.width).toBeLessThan(
      edgeLines(CITY, 1).lines[0]?.width ?? 0,
    );
  });
});

describe('footOf: the figure, the store and the name under a place', () => {
  it('moves the store and the name up to the edge when the figure is hidden', () => {
    for (const zoom of ZOOMS) {
      const [shown, hidden] = [footOf(CITY, zoom, 1), footOf(CITY, zoom, 0)];
      expect(hidden.store).toBeLessThan(shown.store);
      expect(hidden.bottom).toBeLessThan(shown.bottom);
      const { outer } = edgeLines(CITY, zoom);
      expect(hidden.store - storeSize(zoom)).toBeGreaterThanOrEqual(outer);
    }
  });

  it('never lays the store on the figure, nor the name on the store', () => {
    for (const zoom of ZOOMS) {
      const foot = footOf(CITY, zoom, 1);
      expect(foot.store - storeSize(zoom)).toBeGreaterThanOrEqual(
        foot.figure + FIGURE.size / 2 - 1,
      );
      expect(foot.bottom).toBeGreaterThanOrEqual(foot.store + storeSize(zoom));
    }
  });

  it('keeps the name off a range that stands under the helmet while the figure is hidden', () => {
    const range = { ...CITY, side: 'enemy', units: null, stock: null, room: 0 } as const;
    expect(footOf({ ...range, span: '3-5' }, 1, 0).bottom).toBe(footOf(range, 1, 1).bottom);
    expect(footOf(range, 1, 0).bottom).toBeLessThan(footOf(range, 1, 1).bottom);
  });
});

describe('the signs on the edge', () => {
  it('stand apart: the points and the star up right, the ground up left', () => {
    for (const zoom of ZOOMS) {
      const [laurel, star, shield] = [
        laurelAt(CITY.radius, zoom),
        starAt(CITY.radius, zoom),
        shieldAt(CITY.radius, zoom),
      ];
      expect(laurel.x).toBeGreaterThan(0);
      expect(star.x).toBeGreaterThan(0);
      expect(shield.x).toBeLessThan(0);
      for (const sign of [laurel, star, shield]) expect(sign.y).toBeLessThan(0);
      expect(laurel.x - laurel.size).toBeGreaterThan(shield.x + shield.size);
    }
  });

  it('never lie on the number of the helmet, on the smallest edge either', () => {
    for (const zoom of [0.3, ...ZOOMS]) {
      for (const at of [laurelAt, shieldAt, starAt]) {
        const sign = at(cityRadius(3), zoom);
        expect(Math.hypot(sign.x, sign.y) - sign.size).toBeGreaterThanOrEqual(8 - 1e-9);
      }
    }
  });

  it('keep a least size on the screen when the map is far away', () => {
    expect(laurelAt(CITY.radius, 0.01).size).toBe(laurelAt(CITY.radius, 0.1).size);
    expect(storeSize(0.01)).toBe(storeSize(0.1));
  });

  it('a link torn by hunger stands beside the store, not on it', () => {
    const at = linkAt({ ...CITY, stock: 2, hunger: 0.5 }, 1, 1);
    const [first] = storeRow(CITY.room, storeSize(1));
    expect(at.x).toBeLessThan((first ?? 0) - storeSize(1));
  });
});

describe('surplusBlocks: the units too many, outside the edge at the left', () => {
  const outer = edgeLines(CITY, 1).outer;

  it('has one block per unit too many, the last one emptying', () => {
    const { blocks, r0 } = surplusBlocks(outer, { n: 2, left: 0.25 }, 1, 40);
    expect(blocks.map((b) => b.full)).toEqual([1, 0.25]);
    expect(r0).toBeGreaterThan(outer);
    for (const b of blocks) expect(Math.cos((b.from + b.to) / 2)).toBeLessThan(0);
  });

  it('is hollow in the safe seconds after a capture: nothing is lost yet', () => {
    const { blocks } = surplusBlocks(outer, { n: 3, left: null }, 1, 40);
    expect(blocks.map((b) => b.full)).toEqual([0, 0, 0]);
    expect(blocks.every((b) => b.rim)).toBe(true);
  });

  it('keeps clear of the shield above and of the figure below, at every zoom and however many', () => {
    const plate = plateWidth('12/10');
    for (const zoom of [0.35, ...ZOOMS]) {
      const edge = edgeLines(CITY, zoom).outer;
      const top = edge + FIGURE.drop - FIGURE.size / 2;
      for (const n of [1, 2, 5, 12]) {
        const { blocks, r0, r1 } = surplusBlocks(edge, { n, left: 1 }, zoom, plate);
        expect(blocks).toHaveLength(n);
        const low = blocks[0]?.from ?? 0;
        const beside = r0 * Math.cos(low) <= -plate / 2;
        const above = r1 * Math.sin(low) <= top;
        expect(beside || above, `zoom ${String(zoom)}, ${String(n)}`).toBe(true);
        expect(blocks.at(-1)?.to).toBeLessThan((5 * Math.PI) / 4);
        for (const b of blocks) expect(b.to).toBeGreaterThan(b.from);
      }
    }
  });
});
