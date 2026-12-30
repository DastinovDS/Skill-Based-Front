import { CanvasTextMetrics, Container, type Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BakedSprite } from './bake.ts';
import { TWEEN_MS } from './tween.ts';
import { helmetFit, helmetWidth } from './helmetFit.ts';
import { EntityKit, Token } from './shapes.ts';
import { helmet, helmetExtent } from '../units/helmet.ts';
import { HELMET_LEAST, UNIT_NUMBER, UNIT_SIDES, YOU } from './style.ts';
import { bakedTexts, testSprites } from './testSprites.ts';

// The helmet (#784, variant Full of #775) is three baked sprites (U1, #347): the back with its
// shadow, casing, strap and plate, the charge fill shown from the bottom by a crop of its frame, and
// the light edge of the dome; the opponent's body flipped, the number in the middle of the dome (#1156).
describe('Token, the helmet as baked sprites', () => {
  let kit: EntityKit;
  let token: Token;
  const parts = (): {
    body: Container;
    back: BakedSprite;
    level: BakedSprite;
    beads: BakedSprite;
    question: Text;
    number: Container;
    ink: BakedSprite;
    cut: BakedSprite;
  } => {
    const [body, question, number] = token.view.children;
    const [back, level, beads] = (body?.children ?? []) as BakedSprite[];
    if (body === undefined || back === undefined || level === undefined || beads === undefined) {
      throw new Error('a token is made of sprites');
    }
    return {
      body,
      back,
      level,
      beads,
      question: question as Text,
      number: number as Container,
      ink: number?.children[0] as BakedSprite,
      cut: number?.children[1] as BakedSprite,
    };
  };
  /** The share of the dome the fill shows now. */
  const shown = (): number => {
    const { level } = parts();
    const h = helmet('own', helmetWidth(UNIT_SIDES[1], false));
    return (level.texture.frame.height - 1) / (h.domeBottom - h.domeTop);
  };

  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
    kit = new EntityKit(0, testSprites(), testSprites());
    token = new Token(kit, 1);
  });
  afterEach(() => {
    token.view.destroy({ children: true });
    kit.destroy();
    vi.restoreAllMocks();
  });

  it('fills the dome from the bottom by the share of charged units: a crop of one baked fill', () => {
    token.set({ owner: 0, counts: { units: 4, charged: 1 } });
    const { level } = parts();
    const width = String(helmetWidth(UNIT_SIDES[1], false));
    expect(level.visible).toBe(true);
    expect(level.spec?.key).toBe(`hel-level:own:${width}:${String(YOU)}`);
    expect(level.scale.x).toBe(1);
    // The height reads the share (#508): 1 of 4 is a quarter of the dome.
    expect(shown()).toBeCloseTo(0.25);
    token.set({ owner: 0, counts: { units: 4, charged: 3 } });
    kit.advance(TWEEN_MS);
    expect(level.spec?.key).toBe(`hel-level:own:${width}:${String(YOU)}`);
    expect(shown()).toBeCloseTo(0.75);
    token.set({ owner: 0, counts: { units: 4, charged: 0 } });
    kit.advance(TWEEN_MS);
    expect(level.visible).toBe(false);
  });

  it('eases the fill to a new level without a new texture (#508)', () => {
    token.set({ owner: 0, counts: { units: 4, charged: 4 } });
    const baked = kit.sprites.baked;
    expect(shown()).toBeCloseTo(1);
    token.set({ owner: 0, counts: { units: 4, charged: 1 } });
    // Nothing has moved yet: the drain starts from what was shown.
    expect(shown()).toBeCloseTo(1);
    kit.advance(TWEEN_MS / 4);
    const mid = shown();
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(0.25);
    kit.advance(TWEEN_MS / 4);
    expect(shown()).toBeLessThan(mid);
    kit.advance(TWEEN_MS);
    expect(shown()).toBeCloseTo(0.25);
    expect(kit.sprites.baked).toBe(baked);
  });

  it('retargets mid-flight from the shown value and fills up too', () => {
    token.set({ owner: 0, counts: { units: 4, charged: 0 } });
    token.set({ owner: 0, counts: { units: 4, charged: 4 } });
    kit.advance(100);
    const now = shown();
    expect(now).toBeGreaterThan(0);
    token.set({ owner: 0, counts: { units: 4, charged: 2 } });
    expect(shown()).toBeCloseTo(now);
    kit.advance(TWEEN_MS);
    expect(shown()).toBeCloseTo(0.5);
  });

  it('shows a new token, an unknown one and a ghost at once, with no easing', () => {
    token.set({ owner: 0, counts: { units: 4, charged: 3 } });
    expect(shown()).toBeCloseTo(0.75);
    token.set({ owner: 0, counts: null });
    expect(parts().level.visible).toBe(false);
    token.set({ owner: 0, counts: { units: 4, charged: 2 }, ghost: true });
    expect(shown()).toBeCloseTo(0.5);
  });

  it('drops a token whose view is gone from the easing set', () => {
    token.set({ owner: 0, counts: { units: 4, charged: 4 } });
    token.set({ owner: 0, counts: { units: 4, charged: 1 } });
    token.view.destroy({ children: true });
    expect(() => {
      kit.advance(50);
    }).not.toThrow();
    token = new Token(kit, 1);
  });

  it('has no dividers: the fill edge is smooth, the body is three sprites', () => {
    token.set({ owner: 0, counts: { units: 4, charged: 2 } });
    expect(parts().body.children).toHaveLength(3);
  });

  it('tells the owner by the shape and the facing: own Rim to the right, the opponent Cut to the left', () => {
    token.set({ owner: 0, counts: { units: 4, charged: 1 } });
    expect(parts().body.scale.x).toBe(1);
    expect(parts().back.spec?.key).toContain('hel-back:own:');
    token.set({ owner: 1, counts: { units: 4, charged: 1 } });
    expect(parts().body.scale.x).toBe(-1);
    expect(parts().back.spec?.key).toContain('hel-back:enemy:');
    expect(parts().back.spec?.key).toContain(':solid');
    expect(parts().beads.visible).toBe(false);
    // Units nobody has counted: a dome of beads and a question mark.
    token.set({ owner: 1, counts: null });
    expect(parts().back.spec?.key).toContain(':dashed');
    expect(parts().beads.visible).toBe(true);
    expect(parts().question.visible).toBe(true);
    token.set({ owner: 0, counts: { units: 4, charged: 1 }, ghost: true });
    expect(parts().back.spec?.key).toContain(':dashed');
    // Spent to the last charge: the Soft look (#1077, ui-style 84).
    token.set({ owner: 0, counts: { units: 4, charged: 0 } });
    expect(parts().back.spec?.key).toContain(':spent');
  });

  it('takes the size of the helmet from the number of units, and the casing only inside a city', () => {
    token.set({ owner: 0, counts: { units: 2, charged: 1 } });
    expect(parts().back.spec?.key).toContain(`:${String(helmetWidth(UNIT_SIDES[0], false))}:`);
    expect(parts().back.spec?.key.endsWith(':')).toBe(true);
    token.set({ owner: 0, counts: { units: 20, charged: 1 }, inside: true });
    expect(parts().back.spec?.key).toContain(`:${String(helmetWidth(UNIT_SIDES[3], true))}:`);
    expect(parts().back.spec?.key.endsWith(':i')).toBe(true);
    expect(token.side).toBe(UNIT_SIDES[3]);
  });

  it('puts the one number, all the units, in the middle of the dome, on a road and in a city', () => {
    for (const inside of [false, true]) {
      token.set({ owner: 0, counts: { units: 5, charged: 3 }, inside });
      token.setLabel(true);
      kit.fit();
      const { number } = parts();
      expect(bakedTexts(token.view)).toEqual(['5']);
      const h = helmet('own', helmetWidth(UNIT_SIDES[1], inside));
      expect(number.position.y).toBeCloseTo(h.middle.y);
      expect(number.position.y).toBeLessThan(token.bottom);
    }
  });

  // ui-style 97, B "Two inks": dark on a full charge, light with a dark edge otherwise.
  it('cuts the number dark into the charge only when every unit is charged', () => {
    for (const [units, charged, dark] of [
      [4, 4, true],
      [4, 3, false],
      [4, 0, false],
      [12, 12, true],
      [12, 11, false],
    ] as const) {
      token.view.destroy({ children: true });
      token = new Token(kit, 1);
      token.setLabel(true);
      token.set({ owner: 0, counts: { units, charged } });
      kit.fit();
      const { ink, cut } = parts();
      expect([ink.visible, cut.visible]).toEqual([!dark, dark]);
      expect((dark ? cut : ink).spec?.key).toContain(dark ? ':cut:' : ':ink:');
    }
  });

  it('turns the ink with the fill, and at once for a new token', () => {
    token.setLabel(true);
    token.set({ owner: 0, counts: { units: 4, charged: 3 } });
    kit.fit();
    token.set({ owner: 0, counts: { units: 4, charged: 4 } });
    kit.fit();
    expect(parts().cut.visible).toBe(false);
    kit.advance(TWEEN_MS / 4);
    kit.fit();
    const { ink, cut } = parts();
    // Both inks on their way, as far as the fill is.
    expect(cut.alpha).toBeCloseTo((shown() - 0.75) / 0.25);
    expect(ink.alpha + cut.alpha).toBeCloseTo(1);
    kit.advance(TWEEN_MS);
    kit.fit();
    expect([ink.visible, cut.visible]).toEqual([false, true]);
  });

  it('keeps the number at 16.5 px on the screen from far out and lets it grow close up', () => {
    const world = new Container();
    world.addChild(token.view);
    token.setLabel(true);
    token.set({ owner: 0, counts: { units: 12, charged: 5 }, inside: true, fit: 17 });
    const px = (zoom: number): number => {
      world.scale.set(zoom);
      kit.fit();
      const { number, ink } = parts();
      const size = Number(ink.spec?.key.split(':')[2]);
      return size * number.scale.x * token.view.scale.x * zoom;
    };
    let last = px(0.4);
    expect(last).toBeCloseTo(16.5, 1);
    for (let zoom = 0.42; zoom < 3; zoom *= 1.03) {
      const now = px(zoom);
      expect(now).toBeGreaterThanOrEqual(Math.max(16.5, last) - 0.001);
      // No jump between two steps of the zoom.
      expect(now / last).toBeLessThan(1.04);
      last = now;
    }
    expect(last).toBeGreaterThan(30);
    token.view.removeFromParent();
    world.destroy();
  });

  it('makes a texture only between two baked sizes, however many steps a zoom has', () => {
    const world = new Container();
    world.addChild(token.view);
    token.setLabel(true);
    token.set({ owner: 0, counts: { units: 12, charged: 5 } });
    kit.fit();
    const before = kit.numbers.baked;
    for (let zoom = 0.4; zoom < 4; zoom *= 1.01) {
      world.scale.set(zoom);
      kit.fit();
    }
    expect(kit.numbers.baked - before).toBeLessThanOrEqual(UNIT_NUMBER.baked.length);
    token.view.removeFromParent();
    world.destroy();
  });

  it('draws the helmet of a big group no narrower than that of a small one', () => {
    const world = new Container();
    world.addChild(token.view);
    world.scale.set(0.5);
    // Pressed into its place: narrower than the least width.
    token.set({ owner: 0, counts: { units: 20, charged: 5 }, inside: true, fit: 14 });
    kit.fit();
    const px = token.drawnWidth * 0.5;
    expect(px).toBeCloseTo(HELMET_LEAST.inside);
    expect(token.view.scale.x).toBeCloseTo(token.drawnWidth / token.width);
    world.scale.set(3);
    kit.fit();
    expect(token.drawnWidth).toBe(token.width);
    token.view.removeFromParent();
    world.destroy();
  });

  it('writes a range on a plate under the helmet, or in the dome where the plate has no room', () => {
    token.setLabel(true);
    token.set({ owner: 1, counts: null, range: '3-5' });
    kit.fit();
    expect(parts().ink.spec?.key).toContain('figure:3-5:');
    expect(parts().number.position.y).toBeGreaterThan(token.bottom);
    expect(token.countBox()?.y).toBeGreaterThan(token.bottom);
    token.set({ owner: 1, counts: null, range: '3-5', rangeInside: true });
    kit.fit();
    expect(parts().ink.spec?.key).toContain('number:3-5:');
    expect(parts().number.position.y).toBeLessThan(token.bottom);
    expect(parts().question.visible).toBe(false);
  });

  it('keeps the strap in a city: the icon in a city is the same helmet, a little smaller, with a casing', () => {
    token.set({ owner: 0, counts: { units: 5, charged: 3 }, inside: true });
    const key = parts().back.spec?.key ?? '';
    expect(key).toContain(`:${String(helmetWidth(UNIT_SIDES[1], true))}:`);
    expect(key.endsWith(':i')).toBe(true);
    const h = helmet('own', helmetWidth(UNIT_SIDES[1], true));
    expect(token.bottom).toBeGreaterThan(h.domeBottom);
  });
});

describe('helmetFit: a unit icon stays inside the edge (#940)', () => {
  const span = (width: number): number => {
    const e = helmetExtent(helmet('own', width));
    return Math.max(e.right, -e.left, e.bottom, -e.top);
  };

  it('keeps a helmet that already fits', () => {
    expect(helmetFit('own', 20, 40)).toBe(20);
  });

  it('shrinks a helmet that reaches past the limit until it fits', () => {
    const width = helmetFit('own', 29.6, 12);
    expect(width).toBeLessThan(29.6);
    expect(span(width)).toBeLessThanOrEqual(12.2);
    // The opponent's helmet is the mirror image: the same size, to a quarter unit.
    expect(helmetFit('enemy', 29.6, 12)).toBeCloseTo(width, 0);
  });
});
