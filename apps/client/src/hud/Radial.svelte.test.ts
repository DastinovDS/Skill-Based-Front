import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settings } from '../app/settingsState.svelte.ts';
import Radial from './Radial.svelte';
import { setReducedMotion } from '../render/motion.ts';
import { spreadAngles, type RadialItem } from './radial.ts';

const angles = spreadAngles(3);
const items: RadialItem[] = [
  { id: 'a', angle: angles[0] ?? 270, label: 'Alpha', key: '1' },
  { id: 'b', angle: angles[1] ?? 30, label: 'Beta', key: '2', disabled: true },
  { id: 'c', angle: angles[2] ?? 150, label: 'Gamma', key: '3', current: true },
];

describe('Radial', () => {
  let mounted: Record<string, unknown> | undefined;

  afterEach(() => {
    if (mounted !== undefined) void unmount(mounted);
    mounted = undefined;
    document.body.innerHTML = '';
    settings.matchScale = 1;
  });

  function render(extra: Record<string, unknown> = {}) {
    const calls = {
      hover: vi.fn(),
      choose: vi.fn(),
      close: vi.fn(),
    };
    const target = document.body.appendChild(document.createElement('div'));
    mounted = mount(Radial, {
      target,
      props: {
        items,
        label: 'Menu',
        at: { x: 400, y: 300 },
        hover: null,
        onhover: calls.hover,
        onchoose: calls.choose,
        onclose: calls.close,
        closeLabel: 'Close',
        ...extra,
      },
    });
    flushSync();
    return { target, calls };
  }

  // The menu is drawn at the scale of the match (ui-style 67): the hole, the rings and the click
  // outside are read at the drawn size. The big ring is 34 to 150 px at 100 %.
  it.each([1, 1.25, 1.5])('hits the drawn ring at the scale %s', (scale) => {
    settings.matchScale = scale;
    const { target, calls } = render({ modal: true });
    const box = target.querySelector<HTMLElement>('.radial');
    const backdrop = target.querySelector('.backdrop');
    expect(box?.style.zoom).toBe(String(scale));
    // The first sector is up: its points stand above the middle (400, 300).
    const click = (distance: number): void => {
      backdrop?.dispatchEvent(
        new MouseEvent('click', { clientX: 400, clientY: 300 - distance * scale, bubbles: true }),
      );
    };
    for (const inside of [35, 149]) click(inside);
    expect(calls.choose.mock.calls).toEqual([['a'], ['a']]);
    expect(calls.close).not.toHaveBeenCalled();
    for (const outside of [33, 151]) click(outside);
    expect(calls.choose).toHaveBeenCalledTimes(2);
    expect(calls.close).toHaveBeenCalledTimes(2);
    window.dispatchEvent(
      new MouseEvent('pointermove', { clientX: 400, clientY: 300 - 149 * scale }),
    );
    expect(calls.hover).toHaveBeenLastCalledWith('a');
  });

  it('moves whole inside the window at its drawn size', () => {
    settings.matchScale = 1.5;
    const { target } = render({ at: { x: 10, y: 10 } });
    const box = target.querySelector<HTMLElement>('.radial');
    // Under `zoom` the offsets are in the menu's own px: the corner of the window is 0 either way.
    expect(box?.style.left).toBe('0px');
    expect(box?.style.top).toBe('0px');
  });

  it('draws every sector with its name and key, and marks the current one', () => {
    const { target } = render();
    const sectors = [...target.querySelectorAll('.sector')];
    expect(sectors).toHaveLength(3);
    expect(sectors[0]?.textContent).toContain('Alpha');
    expect(sectors[0]?.textContent).toContain('1');
    expect(sectors[2]?.getAttribute('aria-checked')).toBe('true');
    expect(sectors[2]?.textContent).toContain('✓');
    expect(sectors[1]?.getAttribute('aria-disabled')).toBe('true');
  });

  it('draws the icon of a sector over its name, at the size of the ring, and none without one', () => {
    const withIcons: RadialItem[] = [
      { id: 'a', angle: angles[0] ?? 270, label: 'Alpha', icon: 'cancel' },
      { id: 'b', angle: angles[1] ?? 30, label: 'Beta' },
    ];
    // The big ring (the stance menu) draws 30 px, a narrow one 24 px: never under 20.
    const big = render({ items: withIcons });
    const bigIcons = big.target.querySelectorAll('.sector .glyph');
    expect(bigIcons).toHaveLength(1);
    expect(bigIcons[0]?.getAttribute('data-icon')).toBe('cancel');
    expect(bigIcons[0]?.querySelector('svg')?.getAttribute('width')).toBe('30');
    void unmount(mounted as Record<string, unknown>);
    mounted = undefined;
    document.body.innerHTML = '';
    const small = render({ items: withIcons, ring: { inner: 26, outer: 96 } });
    expect(small.target.querySelector('.sector .glyph svg')?.getAttribute('width')).toBe('24');
    // The icon is decorative: the name of the sector is its text.
    expect(small.target.querySelector('.sector .glyph svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });

  it('lights the sector under the pointer by angle, and not a disabled one', () => {
    const { calls } = render();
    // Straight up from the middle (400, 300): the first sector.
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 400, clientY: 220 }));
    expect(calls.hover).toHaveBeenLastCalledWith('a');
    // Down right (the angle of 30 degrees) is the disabled one: nothing lights (the owner keeps
    // `hover` null here, so no call is made at all).
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 470, clientY: 340 }));
    expect(calls.hover).toHaveBeenCalledTimes(1);
  });

  it('lights nothing in the hole, past the rim or in a gap: the hit area is the drawn segment', () => {
    const { calls } = render();
    const at = (x: number, y: number) =>
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y }));
    at(402, 302); // the hole
    at(400, 300 - 150 - 5); // just past the outer radius of the big ring (150)
    at(400, -400);
    at(400 + 90 * Math.cos((330 * Math.PI) / 180), 300 + 90 * Math.sin((330 * Math.PI) / 180)); // a gap
    expect(calls.hover).not.toHaveBeenCalled();
    at(400, 300 - 150 + 2); // inside the rim
    expect(calls.hover).toHaveBeenLastCalledWith('a');
  });

  it('shows the hover the owner keeps', () => {
    const { target } = render({ hover: 'c' });
    expect(target.querySelector('.sector.hover')?.textContent).toContain('Gamma');
  });

  it('chooses a clicked sector, but not a disabled one', () => {
    const { target, calls } = render();
    const sectors = target.querySelectorAll<SVGGElement>('.sector');
    sectors[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls.choose).not.toHaveBeenCalled();
    sectors[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls.choose).toHaveBeenCalledWith('a');
  });

  it('has no click-away area unless modal; a modal one closes, or picks the sector under the click', () => {
    expect(render().target.querySelector('.backdrop')).toBeNull();
    document.body.innerHTML = '';
    const { target, calls } = render({ modal: true });
    const backdrop = target.querySelector<HTMLButtonElement>('.backdrop');
    expect(backdrop).not.toBeNull();
    backdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }));
    expect(calls.close).toHaveBeenCalledOnce();
    // A click on the drawn segment of the first sector chooses it.
    backdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 400, clientY: 230 }));
    expect(calls.choose).toHaveBeenCalledWith('a');
    // In a gap or in the hole nothing is chosen: the menu closes.
    backdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 402, clientY: 302 }));
    expect(calls.close).toHaveBeenCalledTimes(2);
  });

  it('follows a moving anchor and closes when the thing is gone', async () => {
    let spot: { x: number; y: number } | null = { x: 100, y: 100 };
    vi.useFakeTimers();
    try {
      const { target, calls } = render({ at: () => spot, clamp: false });
      const box = target.querySelector<HTMLElement>('.radial');
      const first = box?.style.left;
      spot = { x: 300, y: 100 };
      await vi.advanceTimersByTimeAsync(50);
      expect(box?.style.left).not.toBe(first);
      spot = null;
      await vi.advanceTimersByTimeAsync(50);
      expect(calls.close).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is a plain disc with its content in the middle when it has no sectors', () => {
    const { target } = render({ items: [], disc: 100 });
    expect(target.querySelector('circle.disc')).not.toBeNull();
    expect(target.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('grows from the centre of the ring, and not at all with less motion', () => {
    const { target } = render();
    const box = target.querySelector<HTMLElement>('.radial');
    expect(box?.classList.contains('grow')).toBe(true);
    // The origin of the growth is the middle of the ring inside the box.
    expect(box?.style.transformOrigin).toMatch(/^\d+(\.\d+)?px \d+(\.\d+)?px$/);
    void unmount(mounted ?? {});
    mounted = undefined;
    document.body.innerHTML = '';
    setReducedMotion(true);
    try {
      const { target: still } = render();
      expect(still.querySelector('.radial')?.classList.contains('grow')).toBe(false);
    } finally {
      setReducedMotion(null);
    }
  });
});
