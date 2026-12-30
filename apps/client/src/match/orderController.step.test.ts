import { describe, expect, it } from 'vitest';
import { DEV_RULES_FLOW, devSnapshot } from '../hud/devFeed.ts';
import { HudState } from '../hud/hudState.svelte.ts';
import { DEFAULT_MAP } from '../map/bundledMaps.ts';
import type { Command } from '../protocol.gen.ts';
import { OrderBook } from './orderBook.ts';
import { OrderController, type OrderLocks, type StepPlaces } from './orderController.ts';

// A click in a chapter step that names a place (#1145, docs/design/tutorial.md 4.0): while the next
// click is a city's menu, anything of the city (the helmet in it too) opens the menu; while it is a
// group, the same places select the group. Outside chapters a click is as before.
const snapshot = devSnapshot(DEFAULT_MAP, DEV_RULES_FLOW, 30);
const group = snapshot.view.groups[0];
if (group?.location.kind !== 'node') throw new Error('the dev snapshot has no group in a node');
const home = group.location.node;
const road = DEFAULT_MAP.edges.find((e) => e.a === home || e.b === home);
if (road === undefined) throw new Error('the home node has no road');
const next = road.a === home ? road.b : road.a;

const helmet = { kind: 'group', id: group.id, node: home } as const;
const city = { kind: 'node', id: home } as const;
const area = { kind: 'edge', id: road.id, cell: home } as const;

function setup(places: Partial<StepPlaces> | null) {
  const hud = new HudState({
    me: 0,
    nicks: ['Ember', 'Bot'],
    rules: DEV_RULES_FLOW,
    map: DEFAULT_MAP,
  });
  hud.onSnapshot(snapshot);
  const sent: Command[] = [];
  const locks: OrderLocks | null =
    places === null
      ? null
      : {
          shows: () => true,
          allows: (cmd) => cmd.type === 'move',
          allowsFacts: () => true,
          refused: () => undefined,
          places: () => ({ menus: [], groups: [], nodes: [], ...places }),
        };
  const controller = new OrderController({
    hud,
    map: DEFAULT_MAP,
    rules: DEV_RULES_FLOW,
    book: new OrderBook(),
    send: (cmd) => sent.push(cmd),
    locks,
  });
  return { hud, sent, controller };
}

const menuOf = (c: OrderController): number | null =>
  c.cityMenu.current.open ? c.cityMenu.current.target : null;

describe('a step whose next click is a city menu', () => {
  it.each([
    ['the helmet', helmet],
    ['the circle', city],
    ['the area', area],
  ])('opens the menu on %s', (_, hit) => {
    const { controller, hud } = setup({ menus: [home] });
    controller.click(hit, false);
    expect(menuOf(controller)).toBe(home);
    expect(hud.selection).toEqual({ kind: 'node', id: home });
  });

  it('keeps the menu on a second click', () => {
    const { controller } = setup({ menus: [home] });
    controller.click(helmet, false);
    controller.click(helmet, false);
    expect(menuOf(controller)).toBe(home);
  });

  it('opens it with a group or another place selected, and sends no order', () => {
    const { controller, hud, sent } = setup({ menus: [home] });
    hud.select({ kind: 'group', id: group.id });
    controller.click(city, false);
    expect(menuOf(controller)).toBe(home);
    hud.select({ kind: 'node', id: next });
    controller.click(helmet, false);
    expect(hud.selection).toEqual({ kind: 'node', id: home });
    expect(sent).toEqual([]);
  });
});

describe('a step whose next click is a group', () => {
  it.each([
    ['the helmet', helmet],
    ['the circle', city],
    ['the area', area],
  ])('selects the group on %s', (_, hit) => {
    const { controller, hud } = setup({ groups: [home] });
    controller.click(hit, false);
    expect(hud.selection).toEqual({ kind: 'group', id: group.id });
    expect(menuOf(controller)).toBeNull();
  });

  it('lets an open menu go', () => {
    const { controller, hud } = setup({ groups: [home] });
    controller.cityMenu.open(next);
    hud.select({ kind: 'node', id: next });
    controller.click(city, false);
    expect(menuOf(controller)).toBeNull();
    expect(hud.selection).toEqual({ kind: 'group', id: group.id });
  });
});

describe('outside a chapter step', () => {
  it.each([
    ['without locks', null],
    ['with a step that names another place', { menus: [next], groups: [next] }],
  ])('a click on the helmet selects the group, on the circle the city (%s)', (_, places) => {
    const { controller, hud } = setup(places);
    controller.click(helmet, false);
    expect(hud.selection).toEqual({ kind: 'group', id: group.id });
    controller.deselect();
    controller.click(city, false);
    expect(hud.selection).toEqual({ kind: 'node', id: home });
  });
});
