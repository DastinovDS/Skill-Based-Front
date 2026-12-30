import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import StartBanner from './StartBanner.svelte';

describe('StartBanner: the first seconds of a match (U4)', () => {
  let mounted: Record<string, unknown>[] = [];

  afterEach(() => {
    for (const m of mounted) void unmount(m);
    mounted = [];
    document.body.innerHTML = '';
  });

  function show(): HTMLElement {
    setLocale('en');
    const target = document.body.appendChild(document.createElement('div'));
    mounted.push(mount(StartBanner, { target, props: { visible: true } }));
    flushSync();
    return target;
  }

  it('says where the capital is, without a colour or an opponent (#1100)', () => {
    expect(show().querySelector('.banner')?.textContent.trim()).toBe('Your capital is here');
  });

  it('sets the capital star in ink in a rule with two lozenges, not a coloured triangle (#968)', () => {
    show();
    const mark = document.body.querySelector('.banner .mark');
    expect(mark).not.toBeNull();
    expect(mark?.querySelectorAll('.star')).toHaveLength(1);
    expect(mark?.querySelectorAll('.loz')).toHaveLength(1);
    expect(mark?.querySelector('rect[mask]')).not.toBeNull();
    expect(mark?.getAttribute('aria-hidden')).toBe('true');
  });
});
