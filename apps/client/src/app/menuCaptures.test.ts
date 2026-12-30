import { describe, expect, it } from 'vitest';
import { CAPTURE } from '../render/style.ts';
import {
  CAPTURE_TIMES,
  captureEnds,
  captureLook,
  capturedNodes,
  capturesAt,
  ownersAt,
  type Capture,
} from './menuCaptures.ts';
import { ENTRY_WORLD, MENU_WORLD, type MenuWorld } from './menuMap.ts';
import { menuTerritory } from './menuPieces.ts';
import { floodBox } from './menuPaint.ts';
import { layoutScene } from './menuScene.ts';

const WORLDS: readonly [string, MenuWorld][] = [
  ['menu', MENU_WORLD],
  ['entry', ENTRY_WORLD],
];

const neighbours = (world: MenuWorld, a: number, b: number): boolean =>
  world.map.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));

describe('the loop of captures behind the screens (#866)', () => {
  for (const [name, world] of WORLDS) {
    describe(`on the ${name} map (${world.map.meta.name})`, () => {
      const { script, owners } = world;

      it('takes places of the front, each from a neighbour the taker holds then', () => {
        expect(script.captures.length).toBeGreaterThanOrEqual(4);
        for (const capture of script.captures) {
          expect(neighbours(world, capture.from, capture.node)).toBe(true);
          const { flip } = captureEnds(capture);
          const before = ownersAt(owners, script, capture.at);
          expect(before[capture.from]).toBe(capture.by);
          expect(before[capture.node]).toBe(capture.by === 0 ? 1 : 0);
          // The taker still holds its side when it walks in, and the node changes hands then.
          expect(ownersAt(owners, script, capture.at + flip - 0.01)[capture.node]).toBe(
            capture.by === 0 ? 1 : 0,
          );
          expect(ownersAt(owners, script, capture.at + flip + 0.01)[capture.node]).toBe(capture.by);
        }
      });

      it('never takes a capital, and leaves the story of the menu alone', () => {
        for (const node of capturedNodes(script))
          expect(world.map.nodes[node]?.kind).not.toBe('capital');
      });

      it('returns to its owners at the end of the loop: every capture is taken back', () => {
        expect(ownersAt(owners, script, 0)).toEqual([...owners]);
        expect(ownersAt(owners, script, script.period - 1e-6)).toEqual([...owners]);
        for (const node of capturedNodes(script)) {
          const flips = script.captures.filter((c) => c.node === node);
          expect(flips.length % 2).toBe(0);
        }
      });

      it('has no seam: nothing is under way at the turn of the loop and every moment repeats', () => {
        expect(capturesAt(script, script.period - 1e-6)).toEqual([]);
        expect(capturesAt(script, 0)).toEqual([]);
        for (let g = 0; g < script.period; g += 0.25) {
          expect(ownersAt(owners, script, g + script.period)).toEqual(ownersAt(owners, script, g));
          expect(capturesAt(script, g + 3 * script.period).map((m) => m.u)).toEqual(
            capturesAt(script, g).map((m) => m.u),
          );
        }
      });

      it('runs one capture at a time', () => {
        for (let g = 0; g < script.period; g += 0.1) {
          expect(capturesAt(script, g).length).toBeLessThanOrEqual(1);
        }
        const inTurn = [...script.captures].sort((a, b) => a.at - b.at);
        inTurn.forEach((capture, i) => {
          const next = inTurn[(i + 1) % inTurn.length] ?? capture;
          expect((next.at - capture.at + script.period) % script.period).toBeGreaterThanOrEqual(
            captureEnds(capture).over,
          );
        });
      });

      it('repaints a box round each capture that holds its area and the roads of its city', () => {
        const scene = layoutScene(world.map, 1280, 800, owners);
        const cells = menuTerritory(world.map, world.geo).cells;
        for (const node of capturedNodes(script)) {
          const box = floodBox(scene, cells, node, 1);
          expect(box).not.toBeNull();
          const at = scene.nodes.find((n) => n.id === node);
          if (box === null || at === undefined) continue;
          expect(at.x).toBeGreaterThan(box.x);
          expect(at.x).toBeLessThan(box.x + box.w);
          expect(box.w).toBeLessThan(scene.width);
        }
      });
    });
  }

  it('lays the menu front through the window, the meeting city neutral', () => {
    // Wheatgate: the orders of a found pair meet there (menuStory.ts).
    expect(MENU_WORLD.owners[8]).toBeNull();
    expect(MENU_WORLD.owners.filter((o) => o === null)).toHaveLength(1);
  });
});

describe('captureLook (the capture of the match, #1148)', () => {
  const own: Capture = {
    node: 1,
    from: 0,
    by: 0,
    at: 0,
    force: [4, 4],
    guard: [2, 1],
    rounds: ['both', 'by', 'by'],
  };
  const theirs: Capture = { ...own, by: 1 };
  const { approach } = CAPTURE_TIMES;
  const { lastShot, flip, calm, over } = captureEnds(own);

  it('walks to the city, then fights a round every 2 s from the contact on', () => {
    expect(captureLook(own, 1).approach).not.toBeNull();
    expect(captureLook(own, 1).fight).toBeNull();
    expect(captureLook(own, approach).approach).toBeNull();
    expect(captureLook(own, approach).fight).toBe(0);
    // Three rounds at 2, 4 and 6 s; the last shot flies half a second (ui-style 85).
    expect(lastShot).toBeCloseTo(approach + 6.5, 6);
    // The same clock runs until the fallen are gone, 5 s after the last shot and a fade of 0.3 s (91).
    expect(captureLook(own, lastShot).fight).toBeCloseTo(65, 6);
    expect(over).toBeCloseTo(lastShot + 5.3, 6);
  });

  it('shows the garrison until the contact and the winner once it is in', () => {
    expect(captureLook(own, 1).guard).toBeNull();
    expect(captureLook(own, approach - 0.01).guard).toBe(1);
    expect(captureLook(own, approach).guard).toBeNull();
    expect(captureLook(own, calm - 0.01).winner).toBeNull();
    expect(captureLook(own, calm + 0.01).winner).toBe(1);
    expect(captureLook(own, over).winner).toBeNull();
  });

  it('floods the area and rings the city as it changes hands, without a flag', () => {
    expect(flip).toBeGreaterThan(lastShot);
    expect(captureLook(own, flip - 0.01).flood).toBeNull();
    const after = captureLook(own, flip + 0.3);
    expect(after.flood?.pos).toBeGreaterThan(0);
    expect(after.ring?.ring).toBeGreaterThan(0);
    expect(after).not.toHaveProperty('flag');
    expect(captureLook(own, flip + CAPTURE.clean.to / 1000 + 0.01).flood).toBeNull();
  });

  it('draws the capture of the opponent at half strength, as the match does', () => {
    const rim = captureLook(own, flip + 0.3).flood?.rim ?? 0;
    expect(captureLook(theirs, flip + 0.3).flood?.rim).toBeCloseTo(rim * CAPTURE.calm, 6);
  });
});
