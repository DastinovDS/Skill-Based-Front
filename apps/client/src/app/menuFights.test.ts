import { describe, expect, it } from 'vitest';
import { captureEnds, fightOf, CAPTURE_TIMES } from './menuCaptures.ts';
import { CONTACT, fightTimes, tellFight, type Fight } from './menuFights.ts';
import { MenuLines } from './menuLines.ts';
import { ENTRY_WORLD, MENU_WORLD } from './menuMap.ts';
import { menuTerritory } from './menuPieces.ts';
import { PIECES_PX, layoutEntry, layoutScene, menuCityRadius } from './menuScene.ts';

const WORLDS = [
  { name: 'menu', world: MENU_WORLD, layout: layoutScene },
  { name: 'entry', world: ENTRY_WORLD, layout: layoutEntry },
] as const;

/** How many units a place holds (DEC-22, item 1; DEC-23, item 1). */
const CAPACITY = {
  capital: 10,
  city_large: 8,
  city_medium: 6,
  city_small: 4,
  province: 3,
} as const;

const none = { colours: [0, 0] as const, ratio: 1, seen: () => 1 };

/** A canvas that takes every call and draws nothing. */
const blank = new Proxy(
  {},
  { get: () => () => undefined, set: () => true },
) as CanvasRenderingContext2D;

describe('the fights of the menu picture, told by the match (#1148)', () => {
  for (const { name, world, layout } of WORLDS) {
    const { map, script } = world;
    const road = (a: number, b: number): number =>
      map.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));

    describe(`the captures of the ${name} map`, () => {
      for (const capture of script.captures) {
        const fight = fightOf(capture, road(capture.from, capture.node));
        const what = `${String(capture.node)} from ${String(capture.from)}`;

        it(`${what}: the beats of the match and of the script agree`, () => {
          const story = tellFight(map, fight);
          const t = fightTimes(capture.rounds.length);
          expect(story.start).toBe(CONTACT);
          expect(story.lastShot).toBeCloseTo(CONTACT + t.lastShot, 6);
          expect(story.flip).toBeCloseTo(CONTACT + t.flip, 6);
          expect(story.calm).toBeCloseTo(CONTACT + t.calm, 6);
          const ends = captureEnds(capture);
          expect(ends.flip).toBeCloseTo(CAPTURE_TIMES.approach + t.flip / 10, 6);
        });

        it(`${what}: every defender falls, no attacker, and the winner can pay (DEC-38)`, () => {
          const story = tellFight(map, fight);
          const loser = capture.by === 0 ? 1 : 0;
          // Each shot spends a charge: it cancels one of the enemy or kills a unit.
          const both = capture.rounds.filter((r) => r === 'both').length;
          expect(both).toBe(capture.guard[1]);
          expect(capture.rounds.length - both).toBe(capture.guard[0]);
          expect(story.fallen).toHaveLength(capture.guard[0]);
          for (const { unit } of story.fallen) expect(unit.side).toBe(loser);
          expect(capture.force[1] - capture.rounds.length).toBeGreaterThanOrEqual(1);
          // No more units than the place holds may come (DEC-22, DEC-23).
          const kind = map.nodes[capture.node]?.kind ?? 'province';
          expect(capture.force[0]).toBeLessThanOrEqual(CAPACITY[kind]);
        });
      }

      it('ends with one helmet a capture, in the city', () => {
        const scene = layout(map, 1280, 800, world.owners);
        const lines = new MenuLines(scene, 0.7, menuTerritory(map, world.geo).cells);
        const ps = Math.min(scene.scale, PIECES_PX);
        for (const capture of script.captures) {
          const fight = fightOf(capture, lines.road(capture.from, capture.node));
          const node = scene.nodes.find((n) => n.id === capture.node);
          if (node === undefined) throw new Error('no node');
          const { flip } = fightTimes(capture.rounds.length);
          const crowns = lines.draw(blank, fight, flip, none);
          expect(crowns).toHaveLength(1);
          expect(crowns[0]?.side).toBe(capture.by);
          expect(
            Math.hypot((crowns[0]?.x ?? 0) - node.x, (crowns[0]?.y ?? 0) - node.y),
          ).toBeLessThan(menuCityRadius(node.kind) * ps);
        }
      });
    });
  }

  it('tells a fight on a road that nobody walks away from', () => {
    const fight: Fight = {
      node: null,
      road: 0,
      outer: 1,
      forces: [
        [3, 3],
        [2, 1],
      ],
      rounds: ['both', 0, 0],
      times: [20, 28, 36],
      end: 'road',
    };
    const story = tellFight(ENTRY_WORLD.map, fight);
    expect(story.fallen).toHaveLength(2);
    expect(story.helms).toHaveLength(1);
    expect(story.helms[0]?.gone).toBe(Infinity);
  });
});
