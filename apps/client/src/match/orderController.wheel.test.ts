import { describe, expect, it } from 'vitest';
import { DEV_RULES_FLOW, devSnapshot } from '../hud/devFeed.ts';
import { HudState } from '../hud/hudState.svelte.ts';
import { DEFAULT_MAP } from '../map/bundledMaps.ts';
import type { Command, GroupView, ReachSplit, SnapshotMsg } from '../protocol.gen.ts';
import { OrderBook } from './orderBook.ts';
import { OrderController, PLAN_BONUS } from './orderController.ts';
import { WHEEL_GESTURE_GAP_MS } from './wheelSteps.ts';

// The planned order bonus by E, hover and wheel (#793), on the `mvp-4` rules (economy v2).
const RULES = DEV_RULES_FLOW;
const base = devSnapshot(DEFAULT_MAP, RULES, 30);
const homeNode = base.view.nodes.find((n) => n.owner === 0 && n.warehouse_cap !== null);
const enemyNode = base.view.nodes.find((n) => n.owner === 1);
if (homeNode === undefined || enemyNode === undefined) {
  throw new Error('the dev snapshot lacks nodes');
}
const home = homeNode.id;
const enemy = enemyNode.id;
const farNode = base.view.nodes.find((n) => n.id !== home && n.id !== enemy);
if (farNode === undefined) throw new Error('the dev snapshot lacks a third node');
const far = farNode.id;
const GROUP = 'g-wheel';

function snapshot(charged: number): SnapshotMsg {
  const group: GroupView = {
    id: GROUP,
    units: 9,
    charged,
    mode: 'attack',
    location: { kind: 'node', node: home },
    order: null,
  };
  return { ...base, view: { ...base.view, me: { ...base.view.me, cp: 1000 }, groups: [group] } };
}

function setup(charged = 9, parts: { node: number; units: number }[] = []) {
  // The part that fits goes straight down the road to the target (`ReachSplit.path`, #1004).
  const split: ReachSplit[] = parts.map(({ node, units }) => ({
    node,
    units,
    ticks: units > 0 ? 30 : null,
    path: units > 0 ? [home, node] : null,
  }));
  const hud = new HudState({ me: 0, nicks: ['Ember', 'Bot'], rules: RULES, map: DEFAULT_MAP });
  hud.onSnapshot(snapshot(charged));
  const sent: Command[] = [];
  const clock = { now: 1000 };
  const controller = new OrderController({
    hud,
    map: DEFAULT_MAP,
    rules: RULES,
    book: new OrderBook(() => clock.now),
    send: (cmd) => sent.push(cmd),
    now: () => clock.now,
    queryReach: () => undefined,
  });
  controller.click({ kind: 'group', id: GROUP }, false);
  // The selection asks the server where the group goes; the answer comes after the query.
  controller.onReach({
    type: 'reach',
    group: GROUP,
    tick: 30,
    nodes: [{ node: enemy, ticks: 40, path: [home, enemy] }],
    split,
  });
  return { controller, sent, clock };
}

const eDown = { type: 'keydown', code: 'KeyE', shiftKey: false } as const;
const eUp = { type: 'keyup', code: 'KeyE', shiftKey: false } as const;
/** One wheel event in pixels: up (negative) raises the bonus. */
const roll = (deltaY: number, shiftKey = true) =>
  ({ deltaX: 0, deltaY, deltaMode: 0, shiftKey }) as const;

/** Turns the wheel `n` notches of 100 px, a pause apart (`n` < 0: down). */
function turn(controller: OrderController, clock: { now: number }, n: number): boolean[] {
  const used: boolean[] = [];
  for (let i = 0; i < Math.abs(n); i++) {
    clock.now += WHEEL_GESTURE_GAP_MS;
    used.push(controller.wheel(roll(n > 0 ? -100 : 100)));
  }
  return used;
}

describe('the plan bonus by E, hover and wheel (#793, #797)', () => {
  it('E over a reachable target: the ghost and the counter at +1', () => {
    const { controller } = setup();
    controller.hover({ kind: 'node', id: enemy });
    expect(controller.overlay().bonus).toBeNull();
    controller.key(eDown);
    const overlay = controller.overlay();
    expect(overlay.preview).toEqual({ from: home, to: enemy, planned: true, path: [home, enemy] });
    // A new hover starts at 1 (#797), the cap; no gathering time is told (#940).
    expect(overlay.bonus).toEqual({ node: enemy, bonus: 1, max: PLAN_BONUS.max });
    // E up: an ordinary order, no counter.
    controller.key(eUp);
    expect(controller.overlay().bonus).toBeNull();
    expect(controller.overlay().preview?.planned).toBe(false);
  });

  it('no ghost and no counter over a target the server does not list', () => {
    const { controller } = setup();
    controller.key(eDown);
    controller.hover({ kind: 'node', id: far });
    expect(controller.overlay().preview).toBeNull();
    expect(controller.overlay().bonus).toBeNull();
  });

  it('the wheel with E steps the bonus, one notch one step', () => {
    const { controller, clock } = setup();
    controller.key(eDown);
    controller.hover({ kind: 'node', id: enemy });
    expect(turn(controller, clock, 2)).toEqual([true, true]);
    expect(controller.planBonus).toBe(3);
    expect(controller.overlay().bonus?.bonus).toBe(3);
    turn(controller, clock, -1);
    expect(controller.planBonus).toBe(2);
    expect(controller.overlay().bonus?.bonus).toBe(2);
  });

  it('has no [ ] keys: they neither step the bonus nor are taken (#797)', () => {
    const { controller, clock } = setup();
    controller.key(eDown);
    controller.hover({ kind: 'node', id: enemy });
    turn(controller, clock, 1);
    expect(controller.key({ type: 'keydown', code: 'BracketRight', shiftKey: true })).toBe(false);
    expect(controller.key({ type: 'keydown', code: 'BracketLeft', shiftKey: true })).toBe(false);
    expect(controller.planBonus).toBe(2);
  });

  it('every new hover starts at 1: E up, another target, another selection (#797)', () => {
    const { controller, clock } = setup();
    controller.key(eDown);
    controller.hover({ kind: 'node', id: enemy });
    turn(controller, clock, 3);
    expect(controller.planBonus).toBe(4);
    // E up and down again over the same target: a new hover.
    controller.key(eUp);
    controller.key(eDown);
    expect(controller.overlay().bonus?.bonus).toBe(1);
    turn(controller, clock, 2);
    expect(controller.planBonus).toBe(3);
    // The pointer leaves the target and comes back: a new hover.
    controller.hover({ kind: 'node', id: far });
    controller.hover({ kind: 'node', id: enemy });
    expect(controller.planBonus).toBe(1);
    expect(controller.overlay().bonus?.bonus).toBe(1);
    // Another selection: a new hover.
    turn(controller, clock, 2);
    controller.deselect();
    controller.click({ kind: 'group', id: GROUP }, false);
    controller.hover({ kind: 'node', id: enemy });
    expect(controller.planBonus).toBe(1);
  });

  it('keeps the wheel within 1 and the charged units of the group', () => {
    const { controller, clock } = setup(3);
    controller.key(eDown);
    controller.hover({ kind: 'node', id: enemy });
    turn(controller, clock, 10);
    expect(controller.planBonus).toBe(3);
    expect(controller.overlay().bonus).toMatchObject({ bonus: 3, max: 3 });
    turn(controller, clock, -10);
    expect(controller.planBonus).toBe(PLAN_BONUS.min);
  });

  it('a trackpad swipe does not jump to the cap', () => {
    const { controller, clock } = setup();
    controller.key(eDown);
    controller.hover({ kind: 'node', id: enemy });
    for (let i = 0; i < 40; i++) {
      clock.now += 16;
      controller.wheel(roll(-5));
    }
    // 200 px a frame apart: the first event and one full step after it.
    expect(controller.planBonus).toBe(3);
  });

  it('without E the wheel is left to the zoom; E up starts the gathering afresh', () => {
    const { controller, clock } = setup();
    controller.hover({ kind: 'node', id: enemy });
    expect(controller.wheel(roll(-100, false))).toBe(false);
    expect(controller.planBonus).toBe(1);
    controller.key(eDown);
    clock.now += 16;
    controller.wheel(roll(-5));
    clock.now += 16;
    controller.wheel(roll(-90));
    expect(controller.planBonus).toBe(2);
    controller.key(eUp);
    controller.key(eDown);
    // The 90 px gathered before E went up are gone, and so is the bonus: one step from 1.
    clock.now += 16;
    controller.wheel(roll(-20));
    expect(controller.planBonus).toBe(2);
  });

  it('a click sends the planned order with the bonus the wheel chose', () => {
    const { controller, sent, clock } = setup();
    controller.key(eDown);
    controller.hover({ kind: 'node', id: enemy });
    turn(controller, clock, 3);
    controller.click({ kind: 'node', id: enemy }, false);
    expect(sent).toEqual([{ type: 'move', group: GROUP, dest: enemy, planned: true, bonus: 4 }]);
  });

  it('an E click with no wheel step sends bonus 1 (#797)', () => {
    const { controller, sent } = setup();
    controller.key(eDown);
    controller.hover({ kind: 'node', id: enemy });
    controller.click({ kind: 'node', id: enemy }, false);
    expect(sent).toEqual([{ type: 'move', group: GROUP, dest: enemy, planned: true, bonus: 1 }]);
  });

  it('without a selected group the wheel zooms even with E', () => {
    const { controller } = setup();
    controller.deselect();
    controller.key(eDown);
    expect(controller.wheel(roll(-100))).toBe(false);
  });
});

// #940 (owner 2026-11-11, replacing #928 item 2): a planned order is not given to a target the
// selected single group is too big for (`reach.split`): no line, no counter, no split offer, the
// target is closed to it. An ordinary order keeps the split offer of #762.
describe('a planned order to a target the group is too big for (#940)', () => {
  it('shows no line and no bonus counter, and marks the target closed', () => {
    const { controller } = setup(9, [{ node: far, units: 4 }]);
    controller.key(eDown);
    controller.hover({ kind: 'node', id: far });
    const overlay = controller.overlay();
    expect(overlay.preview).toBeNull();
    expect(overlay.eta).toBeNull();
    expect(overlay.bonus).toBeNull();
    // The server's list still shows the target as one that needs a split.
    expect(overlay.split).toContain(far);
    // The short tip of the closed target (#1100).
    expect(controller.ui.current.closedHover).toBe(far);
    // The target is not lit as one a click would order.
    expect(overlay.hover).toBeNull();
  });

  it('an ordinary order keeps its line and the split offer (#762)', () => {
    const { controller, sent } = setup(9, [{ node: far, units: 4 }]);
    controller.hover({ kind: 'node', id: far });
    const overlay = controller.overlay();
    expect(overlay.preview).toEqual({ from: home, to: far, planned: false, path: [home, far] });
    expect(overlay.bonus).toBeNull();
    // No tip for an ordinary order (#1100).
    expect(controller.ui.current.closedHover).toBeNull();
    controller.click({ kind: 'node', id: far }, false);
    expect(sent).toEqual([]);
    expect(controller.splitMenu.current).toMatchObject({ open: true, n: 4 });
  });

  it('E up and down toggles the closed mark and the line', () => {
    const { controller } = setup(9, [{ node: far, units: 4 }]);
    controller.hover({ kind: 'node', id: far });
    controller.key(eDown);
    controller.overlay();
    expect(controller.ui.current.closedHover).toBe(far);
    controller.key(eUp);
    expect(controller.overlay().preview).not.toBeNull();
    expect(controller.ui.current.closedHover).toBeNull();
  });

  it('the click sends nothing and opens no split offer; the stack limit is told', () => {
    const { controller, sent } = setup(9, [{ node: far, units: 4 }]);
    controller.key(eDown);
    controller.hover({ kind: 'node', id: far });
    controller.overlay();
    controller.click({ kind: 'node', id: far }, false);
    expect(sent).toEqual([]);
    expect(controller.splitMenu.current.open).toBe(false);
    expect(controller.ui.current.notice).toMatchObject({ kind: 'rejected', code: 'STACK_LIMIT' });
  });

  it('closes the target even where not one unit gets there', () => {
    const { controller, sent } = setup(9, [{ node: far, units: 0 }]);
    controller.key(eDown);
    controller.hover({ kind: 'node', id: far });
    expect(controller.overlay().preview).toBeNull();
    expect(controller.overlay().bonus).toBeNull();
    controller.click({ kind: 'node', id: far }, false);
    expect(sent).toEqual([]);
  });
});
