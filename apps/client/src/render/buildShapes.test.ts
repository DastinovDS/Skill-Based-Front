import { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { BakeSpec } from './bake.ts';
import {
  buildFrontSpec,
  dueSpec,
  finishBurstSpec,
  hammerSpec,
  risingSpec,
  strikeSparksSpec,
  waitingSpec,
  wallSpec,
} from './buildShapes.ts';

/** The colours a spec fills and strokes with. */
function colours(spec: BakeSpec): Set<number> {
  const into = new Container();
  spec.draw(into, {
    gradient: (color) => color,
    ramp: (top) => top,
    hair: (width) => width,
    textResolution: (d) => d,
  });
  const out = new Set<number>();
  for (const child of into.children) {
    if (!(child instanceof Graphics)) continue;
    for (const i of child.context.instructions as unknown as {
      data: { style: { color: number } };
    }[])
      out.add(i.data.style.color);
  }
  return out;
}

const OWN = 0x86a6ea;

describe('the shapes of a build at work (#1078)', () => {
  it('has a bounded set of looks: one key per kind and colour, none by time', () => {
    const specs = (['barracks', 'factory'] as const).flatMap((kind) => [
      waitingSpec(kind),
      buildFrontSpec(kind),
      ...[OWN, 0xe5785e].flatMap((c) => [risingSpec(kind, c), wallSpec(kind, c)]),
    ]);
    specs.push(dueSpec(1), hammerSpec(), strikeSparksSpec(), finishBurstSpec());
    expect(new Set(specs.map((s) => s.key)).size).toBe(specs.length);
  });

  it('keeps the colour of the owner for what is paid or done: a build that waits has none', () => {
    expect(colours(waitingSpec('factory')).has(OWN)).toBe(false);
    expect(colours(risingSpec('factory', OWN)).has(OWN)).toBe(true);
    expect([...colours(wallSpec('factory', OWN))]).toEqual([OWN]);
  });

  it('bakes the wall over the solid alone, at 25 px of the 26-unit box, so a crop is its height', () => {
    const { box } = wallSpec('barracks', OWN);
    expect(box.height).toBeCloseTo((17.5 * 25) / 26, 9);
    expect(box.y + box.height).toBeCloseTo((9 * 25) / 26, 9);
  });
});
