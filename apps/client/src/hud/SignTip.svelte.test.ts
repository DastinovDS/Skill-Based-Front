import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import { NO_ANCHORS, type SignHit } from '../render/anchors.ts';
import SignTip from './SignTip.svelte';

// The line on a sign of the map (#1092): one line on the sign itself, nothing elsewhere.
describe('SignTip', () => {
  let mounted: Record<string, unknown> | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    setLocale('en');
  });
  afterEach(() => {
    if (mounted !== null) void unmount(mounted);
    mounted = null;
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  function rest(sign: SignHit['sign'] | null): string | null {
    const canvas = document.body.appendChild(document.createElement('div'));
    canvas.className = 'game-canvas';
    const hit = sign === null ? null : ({ key: `${sign}:1`, sign, box: [1, 1, 9, 9] } as const);
    mounted = mount(SignTip, {
      target: document.body,
      props: { anchors: { ...NO_ANCHORS, signAt: () => hit } },
    });
    flushSync();
    canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    flushSync();
    vi.advanceTimersByTime(500);
    flushSync();
    return document.querySelector('[role="tooltip"]')?.textContent?.trim() ?? null;
  }

  it('says the line of the sign under the pointer', () => {
    expect(rest('warehouse')).toBe(
      'These diamonds are the warehouse: a filled one is a charge, an empty one is room for one.',
    );
  });

  it('names the reason of each chevron', () => {
    expect(rest('groundDown')).toBe(
      'On the plains, the defender loses a charge when a fight starts.',
    );
  });

  it('says nothing elsewhere on the map', () => {
    expect(rest(null)).toBeNull();
  });
});
