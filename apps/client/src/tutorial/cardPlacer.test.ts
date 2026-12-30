import { beforeEach, describe, expect, it } from 'vitest';
import type { CardScene, Size } from './cardPlace.ts';
import { CardPlacer, STRIP_GAP, type PlacerView } from './cardPlacer.ts';
import { covers, type Rect } from './leader.ts';

// A card that stands stays (#1092, docs/design/tutorial.md, section 8): it moves only when something
// it must not cover lies under it and stays there; when no spot is free, the map makes room.
describe('a card in its place', () => {
  const usual: Size = { w: 340, h: 200 };
  const strip: Size = { w: 880, h: 90 };
  const area: Rect = [10, 60, 1270, 710];
  const everything: Rect = [0, 0, 1280, 720];
  const target = { kind: 'circle' as const, x: 640, y: 400, r: 30 };

  let placer: CardPlacer;
  let now: number;
  let keep: Rect[];
  let view: Omit<PlacerView, 'scene' | 'shapes' | 'strip'>;

  beforeEach(() => {
    placer = new CardPlacer();
    now = 1000;
    keep = [[584, 344, 696, 456]];
    view = { card: 1, mayMove: true, easing: false, page: '1280x720' };
  });

  const scene = (): CardScene => ({ area, keep, ahead: [], soft: [], signs: [], target });

  /** Frames for `ms`, 60 a second. */
  function run(ms: number): void {
    for (const end = now + ms; now < end; now += 1000 / 60)
      placer.step(
        { ...view, scene, shapes: () => [usual, strip], strip: () => ({ x: 200, y: 600 }) },
        now,
      );
  }
  const spot = (): { x: number; y: number } => {
    if (placer.place === null) throw new Error('not placed');
    return { x: placer.place.x, y: placer.place.y };
  };

  it('is placed once the page is at rest, and stays there', () => {
    view = { ...view, easing: true };
    run(300);
    expect(placer.place).toBeNull(); // the camera still moves
    view = { ...view, easing: false };
    run(300);
    const first = spot();
    // Something else comes up beside it: no better place makes it move.
    keep = [...keep, [20, 70, 60, 100]];
    run(2000);
    expect(spot()).toEqual(first);
  });

  it('does not move for a thing that only passes under it', () => {
    run(300);
    const first = spot();
    const before = keep;
    keep = [...keep, [first.x, first.y, first.x + 30, first.y + 30]];
    run(110);
    keep = before;
    run(1000);
    expect(spot()).toEqual(first);
  });

  it('moves once from under a thing that stays', () => {
    run(300);
    const first = spot();
    keep = [...keep, [first.x, first.y, first.x + 30, first.y + 30]];
    run(1000);
    const second = spot();
    expect(second).not.toEqual(first);
    expect(covers(second, usual, keep)).toBe(false);
    run(2000);
    expect(spot()).toEqual(second);
  });

  it('a card that may wait asks for no room and no strip, and comes when a spot appears', () => {
    view = { ...view, waits: true };
    keep = [everything];
    run(600);
    expect(placer.place).toBeNull();
    expect([placer.room, placer.dock]).toEqual([0, 0]);
    keep = [[584, 344, 696, 456]];
    run(600);
    expect(covers(spot(), usual, keep)).toBe(false);
  });

  it('a card that may wait goes when its last spot is taken', () => {
    view = { ...view, waits: true };
    run(300);
    spot();
    keep = [everything];
    run(600);
    expect(placer.place).toBeNull();
    expect([placer.room, placer.dock]).toEqual([0, 0]);
  });

  it('asks the camera for room first, then stands in a strip under the map', () => {
    keep = [everything];
    run(150);
    expect([placer.room, placer.dock]).toEqual([usual.h + 2 * STRIP_GAP, 0]);
    run(1000);
    expect([placer.room, placer.dock]).toEqual([0, strip.h + 2 * STRIP_GAP]);
    expect(placer.place).toEqual({ x: 200, y: 600 + STRIP_GAP, w: strip.w });
    // The strip is given back only when no card shows: the map does not jump from card to card.
    view = { ...view, card: 2 };
    keep = [];
    run(500);
    expect(placer.dock).toBeGreaterThan(0);
    view = { ...view, card: null };
    run(50);
    expect([placer.room, placer.dock, placer.place]).toEqual([0, 0, null]);
  });

  it('moves no camera while the match runs or the player holds it', () => {
    view = { ...view, mayMove: false };
    keep = [everything];
    run(500);
    expect([placer.room, placer.dock]).toEqual([0, strip.h + 2 * STRIP_GAP]);
  });

  it('is placed anew in a window of another size', () => {
    keep = [everything];
    run(1500);
    expect(placer.dock).toBeGreaterThan(0);
    keep = [];
    view = { ...view, page: '1920x1080' };
    run(500);
    expect(placer.dock).toBe(0);
    expect(placer.place?.w).toBe(usual.w);
  });
});
