import { afterEach, describe, expect, it, vi } from 'vitest';
import { putHelmet } from './helmetStamps.ts';

const colours = [0x112233, 0x445566] as const;

/** A 2D context that takes every call and counts the pictures it copies. */
function canvas(): { c: CanvasRenderingContext2D; copied: () => number } {
  let copied = 0;
  const c = new Proxy(
    { globalAlpha: 1 },
    {
      get: (target, name) =>
        name === 'globalAlpha'
          ? target.globalAlpha
          : () => {
              if (name === 'drawImage') copied++;
            },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  return { c, copied: () => copied };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the helmets of the menu picture (#1148)', () => {
  it('inks a look once and copies it from then on', () => {
    const ink = canvas();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(ink.c as never);
    const { c, copied } = canvas();
    const at = { x: 10, y: 10, width: 15, face: 1 };
    for (let i = 0; i < 50; i++) putHelmet(c, 'charged', 0, colours, { ...at, x: i }, 1);
    expect(getContext).toHaveBeenCalledTimes(1);
    expect(copied()).toBe(50);
    // The other side and a spent unit have a look of their own; the way it faces needs none.
    putHelmet(c, 'charged', 1, colours, at);
    putHelmet(c, 'empty', 0, colours, at);
    putHelmet(c, 'empty', 0, colours, { ...at, face: -1 });
    expect(getContext).toHaveBeenCalledTimes(3);
    // A helmet that grows walks through a few steps of the density, not one a frame.
    for (let i = 0; i <= 100; i++)
      putHelmet(c, 'fallen', 0, colours, { ...at, width: 12 + i * 0.1 });
    expect(getContext.mock.calls.length).toBeLessThanOrEqual(3 + 5);
  });
});
