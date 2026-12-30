// The geometry of the chapter select (docs/design/ui-style.md, section 95).
import { describe, expect, it } from 'vitest';
import {
  formFor,
  lowBar,
  opensAt,
  PANEL,
  RETURN,
  SEAT,
  SHEET,
  sheetScale,
  SLAB_MS,
  slabAt,
  slabFor,
  slabPath,
} from './charterRoad.ts';

describe('formFor', () => {
  it('has three forms by the window', () => {
    expect(formFor(1280, 772)).toBe('road');
    expect(formFor(1920, 1052)).toBe('road');
    // 960 x 600, a phone held sideways: the list beside the chapter.
    expect(formFor(960, 572)).toBe('split');
    expect(formFor(844, 362)).toBe('split');
    // A phone and a tablet held upright: the chapter in the list.
    expect(formFor(390, 816)).toBe('list');
    expect(formFor(768, 996)).toBe('list');
  });

  it('has the short bar where the room is short', () => {
    expect(lowBar(390, 'list')).toBe(true);
    expect(lowBar(960, 'split')).toBe(true);
    expect(lowBar(768, 'list')).toBe(false);
    expect(lowBar(1280, 'road')).toBe(false);
  });

  it('fits the sheet into the window', () => {
    for (const [w, h] of [
      [980, 552],
      [1280, 692],
      [1920, 1052],
    ] as const) {
      const k = sheetScale(w, h);
      expect(SHEET.width * k).toBeLessThanOrEqual(w);
      expect(SHEET.height * k).toBeLessThanOrEqual(h - 72);
    }
  });
});

describe('the slab', () => {
  it('has one arm: up to a seal of the road, or right to an Advanced one', () => {
    expect(slabFor('attack', null)).toMatchObject({ tx: SEAT.attack[0], th: 1, rh: 0 });
    expect(slabFor('group-orders', null)).toMatchObject({
      ry: SEAT['group-orders'][1],
      th: 0,
      rh: 1,
    });
  });

  it('travels from where it is and arrives exactly', () => {
    const from = slabFor('units', null);
    const to = slabFor('attack', from);
    expect(slabAt(from, to, 0)).toEqual(from);
    const half = slabAt(from, to, SLAB_MS / 2);
    expect(half.tx).toBeGreaterThan(from.tx);
    expect(half.tx).toBeLessThan(to.tx);
    expect(slabAt(from, to, SLAB_MS)).toEqual(to);
  });

  it('pulls one arm in where it was while the other comes out at its place', () => {
    const from = slabFor('defence', null);
    const to = slabFor('supply-distribution', from);
    const half = slabAt(from, to, SLAB_MS / 2);
    expect(half.tx).toBe(from.tx);
    expect(half.ry).toBe(to.ry);
    expect(half.th).toBeLessThan(1);
    expect(half.rh).toBeGreaterThan(0);
  });

  it('is one outline of 12 points, whatever it does', () => {
    const at = slabFor('units', null);
    const path = slabPath(at, 0);
    expect(path.split('L')).toHaveLength(12);
    expect(path.startsWith(`M${PANEL.x0.toFixed(1)} ${PANEL.y0.toFixed(1)}`)).toBe(true);
    expect(slabPath(slabFor('group-orders', at), 0).split('L')).toHaveLength(12);
  });
});

describe('the way back from a chapter', () => {
  it('presses the seal, draws the road, then opens what it leads to, one after another', () => {
    expect(RETURN.press).toBeLessThan(RETURN.road);
    expect(RETURN.road).toBeLessThan(opensAt(0));
    expect([opensAt(1) - opensAt(0), opensAt(2) - opensAt(0)]).toEqual([120, 180]);
  });
});
