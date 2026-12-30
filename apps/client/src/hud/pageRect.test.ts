import { afterEach, describe, expect, it, vi } from 'vitest';

// Both ways of counting under `zoom`: the engine is told apart once, so each test loads the module
// anew. A box of the zoomed element stands at (10, 20) of its own px, 30 x 40, under zoom 1.5.
async function load(probeWidth: number) {
  vi.resetModules();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.style.zoom === '2' ? new DOMRect(0, 0, probeWidth, 0) : new DOMRect(10, 20, 30, 40);
  });
  const outer = document.createElement('div');
  outer.style.zoom = '1.5';
  const inner = outer.appendChild(document.createElement('div'));
  document.body.append(outer);
  const { pageRect } = await import('./pageRect.ts');
  return pageRect(inner);
}

describe('pageRect', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('scales the rect where the engine gives it in the px of the zoomed element', async () => {
    const rect = await load(100);
    expect([rect.x, rect.y, rect.width, rect.height]).toEqual([15, 30, 45, 60]);
  });

  it('leaves a rect that already is in the px of the window', async () => {
    const rect = await load(200);
    expect([rect.x, rect.y, rect.width, rect.height]).toEqual([10, 20, 30, 40]);
  });
});
