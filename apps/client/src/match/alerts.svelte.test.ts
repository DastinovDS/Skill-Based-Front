import { describe, expect, it } from 'vitest';
import { DEV_RULES, devSnapshot } from '../hud/devFeed.ts';
import { DEFAULT_MAP } from '../map/bundledMaps.ts';
import type { FightView, IntentView, SnapshotMsg } from '../protocol.gen.ts';
import { AlertState } from './alerts.svelte.ts';
import { incomingAlerts } from './incoming.ts';

const map = DEFAULT_MAP;
const FIGHT = {
  edge: null,
  point: null,
  attacker: 1,
  next_round_tick: 120,
  groups: [],
  enemy_units: 1,
  enemy_charged: 0,
} as const;
// A delay of the test only: no ruleset has a fixed plan delay since #894 (a plan gathers its bonus).
const DELAY = 30;
const dev = devSnapshot(map, DEV_RULES, 100);
// The scripted fights of the demo are left out: the tests set their own.
const base: SnapshotMsg = { ...dev, view: { ...dev.view, fights: [] } };
const mine = base.view.nodes.filter((n) => n.owner === 0).map((n) => n.id);
const theirs = base.view.nodes.filter((n) => n.owner === 1).map((n) => n.id);
const [home, other] = mine;
const [far] = theirs;
if (home === undefined || other === undefined || far === undefined) throw new Error('small map');

function withIntents(intents: IntentView[], tick = 100): SnapshotMsg {
  return { ...base, tick, view: { ...base.view, intents } };
}
const intent = (id: string, over: Partial<IntentView>): IntentView => ({
  id,
  owner: 1,
  kind: 'planned_move',
  origin: far,
  target: home,
  created_tick: 100,
  ...over,
});

describe('incomingAlerts', () => {
  it('lists enemy planned moves aimed at my city, with the ticks until they leave', () => {
    const snap = withIntents([intent('a', { created_tick: 90 })], 100);
    expect(incomingAlerts(snap, 0, DELAY)).toEqual([
      { kind: 'incoming', node: home, count: 1, ticksLeft: DELAY - 10 },
    ]);
  });

  it('counts several intents on one city and takes the soonest', () => {
    const snap = withIntents([
      intent('a', { created_tick: 95 }),
      intent('b', { created_tick: 100 }),
    ]);
    expect(incomingAlerts(snap, 0, DELAY)).toEqual([
      { kind: 'incoming', node: home, count: 2, ticksLeft: DELAY - 5 },
    ]);
  });

  it('has no countdown once every order has left', () => {
    const snap = withIntents([intent('a', { created_tick: 10 })]);
    expect(incomingAlerts(snap, 0, DELAY)[0]).toMatchObject({ count: 1, ticksLeft: null });
  });

  it('serves the other player the same way', () => {
    const snap = withIntents([intent('a', { owner: 0, origin: home, target: far })]);
    expect(incomingAlerts(snap, 1, DELAY)).toHaveLength(1);
    expect(incomingAlerts(snap, 0, DELAY)).toEqual([]);
  });

  it('puts the soonest first, ties by city id', () => {
    const snap = withIntents([
      intent('a', { target: other, created_tick: 100 }),
      intent('b', { target: home, created_tick: 100 }),
      intent('c', { target: other, created_tick: 99 }),
    ]);
    expect(incomingAlerts(snap, 0, DELAY).map((a) => a.node)).toEqual([other, home]);
  });
});

describe('AlertState', () => {
  it('tells which places the strips on screen name: their names show on the map (#1107)', () => {
    const state = new AlertState(0, DEV_RULES);
    expect(state.spoken()).toEqual([]);
    state.onSnapshot(withIntents([intent('a', { target: other })]));
    expect(state.spoken()).toEqual([other]);
    state.onSnapshot(withIntents([]));
    expect(state.spoken()).toEqual([]);
  });

  it('follows the snapshots and cycles through the alerts on Space', () => {
    const state = new AlertState(0, DEV_RULES);
    expect(state.nextNode()).toBeNull();
    state.onSnapshot(
      withIntents([
        intent('a', { target: other, created_tick: 99 }),
        intent('b', { target: home }),
      ]),
    );
    // No countdown without a plan delay: by city id.
    expect(state.nextNode()).toBe(home);
    expect(state.nextNode()).toBe(other);
    expect(state.nextNode()).toBe(home);
    state.onSnapshot(withIntents([]));
    expect(state.current).toEqual([]);
    expect(state.nextNode()).toBeNull();
  });

  const fight = (node: number | null, start: number): FightView => ({
    ...FIGHT,
    groups: [] as string[],
    shots: [0, 0] as [number, number],
    losses: [0, 0] as [number, number],
    virtual_left: [0, 0] as [number, number],
    mute: [0, 0] as [number, number],
    last_round: null,
    id: `f${String(node)}`,
    node,
    start_tick: start,
  });
  const withFights = (fights: FightView[], intents: IntentView[] = []): SnapshotMsg => {
    const snap = withIntents(intents);
    return { ...snap, view: { ...snap.view, fights } };
  };

  it('takes Space to the fights in own cities, one after the other, older first (#1100)', () => {
    const state = new AlertState(0, DEV_RULES);
    state.onSnapshot(
      withFights([fight(home, 90), fight(other, 80), fight(far, 70), fight(null, 60)]),
    );
    // Not the fight in the enemy's city, not the one on a road; nothing new on the screen.
    expect([state.nextNode(), state.nextNode(), state.nextNode()]).toEqual([other, home, other]);
    expect(state.current).toEqual([]);
    expect(state.spoken()).toEqual([]);
    state.onSnapshot(withFights([]));
    expect(state.nextNode()).toBeNull();
  });

  it('goes to a fight before a city they march on, and leaves a province out (#1100)', () => {
    const state = new AlertState(0, DEV_RULES, [other]);
    state.onSnapshot(
      withFights([fight(other, 80), fight(home, 90)], [intent('a', { target: other })]),
    );
    expect([state.nextNode(), state.nextNode(), state.nextNode()]).toEqual([home, other, home]);
  });
});
