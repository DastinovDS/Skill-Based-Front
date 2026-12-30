import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEV_RULES } from '../../hud/devFeed.ts';
import { setLocale } from '../../i18n/index.ts';
import type { RulesetPublic } from '../../protocol.gen.ts';
import RulesScreen from './RulesScreen.svelte';

// The rules reference (#806, docs/design/tutorial.md section 6) on `GET /api/ruleset`: the numbers of
// the main ruleset mvp-7 as the server sends them (no map tempo), the expected words from section 6.
const MVP7: RulesetPublic = {
  ...DEV_RULES,
  tick_hz: 10,
  match_ticks: 9000,
  cp: { cap: 500, per_period: 50 },
  stances: {
    cp_period_ticks: { economy: 100, balance: 50, war: 40 },
    capital_period_ticks: { economy: 100, balance: 200, war: 400 },
    factories_follow: true,
  },
  combat: { ...DEV_RULES.combat, round_ticks: 20, retreat: 'none' },
  orders: { plan_ticks_per_bonus: 30 },
  victory: { vp_period_ticks: 300 },
  fort: { cost: 150, build_ticks: 100, toll_units: 3, toll_charges: 1 },
};

describe('RulesScreen', () => {
  let mounted: Record<string, unknown>[] = [];

  afterEach(() => {
    for (const m of mounted) void unmount(m);
    mounted = [];
    document.body.innerHTML = '';
  });

  async function open(load: () => Promise<RulesetPublic>, onback = () => undefined) {
    setLocale('en');
    const target = document.body.appendChild(document.createElement('div'));
    mounted.push(
      mount(RulesScreen, {
        target,
        props: { nick: 'Ember', hasPassword: false, map: null, load, onprofile: vi.fn(), onback },
      }),
    );
    flushSync();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    return target;
  }

  function section(target: HTMLElement, title: string): string {
    const head = [...target.querySelectorAll('h3')].find((h) => h.textContent === title);
    return head?.nextElementSibling?.textContent ?? '';
  }

  it('reads the endpoint and shows the five sections of section 6, in order', async () => {
    const load = vi.fn(() => Promise.resolve(MVP7));
    const target = await open(load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(target.querySelector('h2')?.textContent).toBe('Rules');
    const titles = [...target.querySelectorAll('h3')].map((h) => h.textContent);
    expect(titles).toEqual([
      'Supply',
      'Order of a fight',
      'Terrain and forts',
      'Numbers',
      'Rare cases',
    ]);
  });

  it('quotes the numbers of the ruleset', async () => {
    const target = await open(() => Promise.resolve(MVP7));
    const nb = '\u00a0';
    const numbers = section(target, 'Numbers');
    expect(numbers).toContain(
      `0.5${nb}CP every 5${nb}s, up to 5, and each factory makes a charge every 20${nb}s.`,
    );
    expect(numbers).toContain('Bigger maps are faster.');
    expect(numbers).toContain(`Fight rounds come every 2${nb}s`);
    expect(numbers).toContain(`a bonus shot every 3${nb}s`);
    expect(numbers).toContain(`VP every 30${nb}s`);
    expect(numbers).toContain(`most VP wins after 15${nb}minutes.`);
    expect(section(target, 'Terrain and forts')).toContain(
      `gets 1${nb}bonus shot in mountains and loses 1${nb}charge on the plains`,
    );
    expect(section(target, 'Terrain and forts')).toContain(
      `takes 1${nb}charge per 3${nb}units, rounded up`,
    );
    expect(section(target, 'Order of a fight')).toContain(`fires 1${nb}shot, bonus shots first`);
  });

  it('names only the capital when the other factories do not follow the stance', async () => {
    const target = await open(() =>
      Promise.resolve({ ...MVP7, stances: { ...MVP7.stances, factories_follow: false } }),
    );
    expect(section(target, 'Numbers')).toContain('your capital makes a charge');
  });

  it('holds 200 to 250 words, the capital sentence among them', async () => {
    const target = await open(() => Promise.resolve(MVP7));
    const text = [...target.querySelectorAll('h3')]
      .map((h) => h.nextElementSibling?.textContent ?? '')
      .join(' ');
    const words = text.split(/\s+/).filter((word) => word !== '').length;
    expect(words).toBeGreaterThanOrEqual(200);
    expect(words).toBeLessThanOrEqual(250);
    expect(text).toContain(
      'On the roads of your own capital you always see that an enemy is there, even with no group nearby.',
    );
    for (const gone of ['retreat', 'rally', 'capacity', 'esc']) {
      expect(text.toLowerCase()).not.toMatch(new RegExp(`\\b${gone}\\b`));
    }
  });

  it('says when the rules cannot be read, and tries again', async () => {
    const load = vi
      .fn<() => Promise<RulesetPublic>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(MVP7);
    const target = await open(load);
    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      'The rules could not be loaded.',
    );
    const retry = [...target.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
    retry?.click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(target.querySelectorAll('h3')).toHaveLength(5);
  });

  it('"Back to chapters" and Esc go back', async () => {
    const onback = vi.fn();
    const target = await open(() => Promise.resolve(MVP7), onback);
    [...target.querySelectorAll('button')]
      .find((b) => b.textContent === 'Back to chapters')
      ?.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onback).toHaveBeenCalledTimes(2);
  });
});
