import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import { DEFAULT_MAP } from '../map/bundledMaps.ts';
import { OrderBook } from '../match/orderBook.ts';
import { OrderController } from '../match/orderController.ts';
import { DEV_RULES, devSnapshot } from './devFeed.ts';
import { HudState } from './hudState.svelte.ts';
import SplitTip from './SplitTip.svelte';

const snapshot = devSnapshot(DEFAULT_MAP, DEV_RULES, 30);

describe('SplitTip: a planned order closed by the stack limit (#468, #1100)', () => {
  let mounted: Record<string, unknown>[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    setLocale('en');
  });
  afterEach(() => {
    for (const m of mounted) void unmount(m);
    mounted = [];
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  function setup(fit = 0) {
    const hud = new HudState({
      me: 0,
      nicks: ['Ember', 'Bot'],
      rules: DEV_RULES,
      map: DEFAULT_MAP,
    });
    hud.onSnapshot(snapshot);
    const group = snapshot.view.groups.find((g) => g.location.kind === 'node');
    const home = group?.location.kind === 'node' ? group.location.node : null;
    const target = DEFAULT_MAP.nodes.find((n) => n.id !== home && n.kind !== 'province');
    if (group === undefined || home === null || target === undefined) throw new Error('no group');
    const sent: unknown[] = [];
    const orders = new OrderController({
      hud,
      map: DEFAULT_MAP,
      rules: DEV_RULES,
      book: new OrderBook(),
      send: (cmd) => sent.push(cmd),
      queryReach: () => undefined,
    });
    orders.click({ kind: 'group', id: group.id }, false);
    orders.overlay();
    orders.onReach({
      type: 'reach',
      group: group.id,
      tick: 30,
      nodes: [],
      split: [
        {
          node: target.id,
          units: fit,
          ticks: fit > 0 ? 30 : null,
          path: fit > 0 ? [home, target.id] : null,
        },
      ],
    });
    return { orders, hud, target, sent };
  }

  function show(orders: OrderController) {
    const canvas = document.body.appendChild(document.createElement('div'));
    canvas.className = 'game-canvas';
    const root = document.body.appendChild(document.createElement('div'));
    mounted.push(mount(SplitTip, { target: root, props: { orders } }));
    flushSync();
    canvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons: 0 }));
    vi.advanceTimersByTime(400);
    flushSync();
    return root;
  }

  const tipText = (root: HTMLElement): string | undefined =>
    root.querySelector('[role="tooltip"]')?.textContent.replace(/\s+/g, ' ').trim();

  it('says a planned order is too big there, with no key and no place (#1100)', () => {
    const { orders, target, sent } = setup(2);
    orders.key({ type: 'keydown', code: 'KeyE', shiftKey: false });
    orders.hover({ kind: 'node', id: target.id });
    orders.overlay();
    const root = show(orders);
    expect(tipText(root)).toBe('Too big for a planned order.');
    expect(root.querySelector('[role="tooltip"] kbd')).toBeNull();
    // A shape too, not the colour alone: the split icon.
    expect(root.querySelector('[role="tooltip"] svg')).not.toBeNull();
    expect(sent).toEqual([]);
  });

  it('shows nothing over such a target for an ordinary order (#1100)', () => {
    const { orders, target } = setup(2);
    orders.hover({ kind: 'node', id: target.id });
    orders.overlay();
    expect(show(orders).querySelector('[role="tooltip"]')).toBeNull();
  });

  it('shows nothing for a target the group fits to, and sends nothing', () => {
    const { orders, sent } = setup();
    orders.hover(null);
    orders.overlay();
    const root = show(orders);
    expect(root.querySelector('[role="tooltip"]')).toBeNull();
    expect(sent).toEqual([]);
  });
});
