import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, setLocale, t } from '../i18n/index.ts';
import { DEFAULT_MAP } from '../map/bundledMaps.ts';
import { OrderBook } from '../match/orderBook.ts';
import { OrderController, type OrderLocks } from '../match/orderController.ts';
import type { Command } from '../protocol.gen.ts';
import type { MapAnchors } from '../render/anchors.ts';
import CityRadial from './CityRadial.svelte';
import { DEV_RULES, devSnapshot } from './devFeed.ts';
import GroupRadial from './GroupRadial.svelte';
import type { NodeInfo } from './hudData.ts';
import { HudState } from './hudState.svelte.ts';

const snapshot = devSnapshot(DEFAULT_MAP, DEV_RULES, 600);
const group = snapshot.view.groups[0];
if (group?.location.kind !== 'node') throw new Error('the dev snapshot has no group in a node');
const home = group.location.node;
let nodeSpot: { x: number; y: number; r: number } | null = { x: 300, y: 300, r: 20 };
const anchors: MapAnchors = {
  node: () => nodeSpot,
  group: () => ({ x: 300, y: 340, r: 12 }),
};

describe('the radial menus of a city and of a group', () => {
  const initial = getLocale();
  let mounted: Record<string, unknown>[] = [];

  afterEach(() => {
    nodeSpot = { x: 300, y: 300, r: 20 };
    for (const m of mounted) void unmount(m);
    mounted = [];
    setLocale(initial);
    document.body.innerHTML = '';
  });

  function render(
    queue: number | null = 0,
    rules = DEV_RULES,
    built: Partial<Pick<NodeInfo, 'hasBarracks' | 'recruitFull'>> | null = null,
    locks: OrderLocks | null = null,
  ) {
    const hud = new HudState({
      me: 0,
      nicks: ['Ember', 'Bot'],
      rules,
      map: DEFAULT_MAP,
    });
    hud.onSnapshot(snapshot);
    const sent: Command[] = [];
    const orders = new OrderController({
      hud,
      map: DEFAULT_MAP,
      rules,
      book: new OrderBook(),
      send: (cmd) => sent.push(cmd),
      locks,
    });
    // The city the menu knows about: the selected node of the snapshot with the facts over it.
    if (built !== null) hud.select({ kind: 'node', id: home });
    const node = hud.current?.node ?? null;
    const city = built === null || node === null ? node : { ...node, ...built };
    const target = document.body.appendChild(document.createElement('div'));
    mounted.push(
      mount(CityRadial, {
        target,
        props: {
          orders,
          anchors,
          names: hud.nodeName,
          queue,
          city,
        },
      }),
      mount(GroupRadial, {
        target,
        props: { orders, anchors, group: hud.current?.group ?? null, mergeable: 1 },
      }),
    );
    return { target, orders, sent, hud };
  }

  // #1106, ui-style 88: the recruit sector of a full city is off and says so where the price stands.
  const recruitSector = (target: HTMLElement): Element | null =>
    target.querySelector('[data-coach-menu="recruit"]');

  it('a full city: the recruit sector is off and says City full instead of the price', () => {
    const { target, orders } = render(0, DEV_RULES, { hasBarracks: true, recruitFull: true });
    orders.cityMenu.open(home);
    flushSync();
    const sector = recruitSector(target);
    expect(sector?.getAttribute('aria-disabled')).toBe('true');
    expect(sector?.getAttribute('aria-label')).toBe('Recruit, City full');
    expect(sector?.textContent).toContain('City full');
    expect(sector?.querySelector('.figure')).toBeNull();
  });

  it('a city with room keeps the price', () => {
    const { target, orders } = render(0, DEV_RULES, { hasBarracks: true, recruitFull: false });
    orders.cityMenu.open(home);
    flushSync();
    expect(recruitSector(target)?.textContent).not.toContain('City full');
    expect(recruitSector(target)?.querySelector('.figure')).not.toBeNull();
  });

  it('a locked recruit in a full city keeps the look and the tip of the lock (tutorial)', () => {
    const locks: OrderLocks = {
      shows: () => true,
      allows: () => false,
      allowsFacts: () => false,
      refused: () => undefined,
    };
    const { target, orders } = render(
      0,
      DEV_RULES,
      { hasBarracks: true, recruitFull: true },
      locks,
    );
    orders.cityMenu.open(home);
    flushSync();
    const sector = recruitSector(target);
    expect(sector?.classList.contains('locked')).toBe(true);
    expect(sector?.querySelector('.lock')).not.toBeNull();
    expect(sector?.querySelector('title')?.textContent).toBe(t('tutorial.locked'));
    expect(sector?.getAttribute('aria-label')).not.toContain('City full');
    expect(sector?.textContent).not.toContain('City full');
  });

  it('shows nothing until a city or a group is clicked', () => {
    const { target } = render();
    expect(target.querySelector('[role="menu"]')).toBeNull();
  });

  const texts = (target: HTMLElement): string[] =>
    [...target.querySelectorAll('[role="menuitem"]')].map((i) =>
      i.textContent.replace(/\s+/g, ' ').trim(),
    );

  /** The icons drawn in the sectors of a menu: the name of each (`data-icon`) and its size in px. */
  const icons = (target: HTMLElement): { name: string | null; size: number }[] =>
    [...target.querySelectorAll('[role^="menuitem"]')].map((item) => {
      const icon = item.querySelector('.glyph');
      return {
        name: icon?.getAttribute('data-icon') ?? null,
        size: Number(icon?.querySelector('svg')?.getAttribute('width') ?? 0),
      };
    });

  it('the city menu has recruit with an icon and a price only, and recruit sends the command', () => {
    setLocale('en');
    const { target, orders, sent } = render();
    orders.click({ kind: 'node', id: home }, false);
    flushSync();
    const items = [...target.querySelectorAll('[role="menuitem"]')];
    // The glyph, the price and the key: no name, no description. Roads are not here: a click on
    // the road itself raises it (DEC-28, item 7).
    expect(texts(target)[0]).toBe('1R');
    // The CP price is the figure and the CP mark, never the charge lozenge (#829).
    expect(items[0]?.querySelector('.cp-mark')).not.toBeNull();
    expect(items[0]?.querySelector('.mark')).toBeNull();
    expect(icons(target)[0]?.name).toBe('recruit');
    expect(items[0]?.getAttribute('aria-label')).toBe('Recruit, 1 CP');
    expect(items[0]?.getAttribute('aria-disabled')).not.toBe('true');
    items[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    expect(sent).toEqual([{ type: 'recruit', node: home }]);
    // The ring stays up and the city selected: the next click queues the next unit (#450).
    expect(target.querySelector('[role="menu"]')).not.toBeNull();
    items[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    expect(sent).toEqual([
      { type: 'recruit', node: home },
      { type: 'recruit', node: home },
    ]);
    expect(target.querySelector('[role="menu"]')).not.toBeNull();
  });

  it('a menu that loses its city on the map closes and lets the city go (#426)', async () => {
    const { target, orders, hud } = render();
    orders.click({ kind: 'node', id: home }, false);
    flushSync();
    expect(hud.selection).toEqual({ kind: 'node', id: home });
    nodeSpot = null; // the ring has nothing to stand at: it closes itself
    await new Promise((resolve) => requestAnimationFrame(resolve));
    flushSync();
    expect(target.querySelector('[role="menu"]')).toBeNull();
    expect(hud.selection).toBeNull();
  });

  it('a sector that cannot be paid or used is off: dashed, never lit, a click does nothing', () => {
    setLocale('en');
    const rules = { ...DEV_RULES, cost: { ...DEV_RULES.cost, recruit: 9_999_900 } };
    const { target, orders, sent } = render(0, rules);
    orders.click({ kind: 'node', id: home }, false);
    flushSync();
    const recruit = target.querySelector('[role="menuitem"]');
    expect(recruit?.getAttribute('aria-disabled')).toBe('true');
    expect(recruit?.classList.contains('disabled')).toBe(true);
    expect(recruit?.getAttribute('tabindex')).toBe('-1');
    recruit?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    expect(sent).toEqual([]);
    expect(texts(target)[0]).not.toMatch(/[a-z]{3}/); // still no sentence about why
  });

  it('the city menu has no cancel sector: X cancels the last queued unit of the city (DEC-25)', () => {
    setLocale('en');
    const { target, orders, sent } = render(2);
    orders.click({ kind: 'node', id: home }, false);
    flushSync();
    expect(target.querySelector('[aria-label="Cancel recruit"]')).toBeNull();
    orders.key({ type: 'keydown', code: 'KeyX', shiftKey: false });
    flushSync();
    expect(sent).toEqual([{ type: 'cancel_recruit', node: home }]);
    expect(target.querySelector('[role="menu"]')).not.toBeNull(); // stays open (#450)
  });

  it('the group menu dims merge for a lone group', () => {
    setLocale('en');
    const { target, orders, hud } = render();
    orders.click({ kind: 'group', id: group.id }, false);
    orders.click({ kind: 'group', id: group.id }, false); // the second click opens the menu
    flushSync();
    const items = [...target.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')];
    expect(items).toHaveLength(4);
    // Every sector of the group menu has an icon (#350), at least 20 px.
    expect(icons(target)).toHaveLength(4);
    expect(icons(target).map((i) => i.name)).toEqual(['split', 'release', 'cancel', 'merge']);
    expect(icons(target).every((i) => i.size >= 20)).toBe(true);
    const merge = items.find((i) => i.getAttribute('aria-label') === 'Merge');
    expect(merge?.getAttribute('aria-disabled')).toBe('true');
    expect(hud.current?.group?.id).toBe(group.id);
  });
});
