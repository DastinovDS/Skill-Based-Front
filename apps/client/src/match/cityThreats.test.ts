import { describe, expect, it } from 'vitest';
import type { FightView, IntentView, MapFile, SnapshotMsg } from '../protocol.gen.ts';
import { DEV_RULES, devSnapshot } from '../hud/devFeed.ts';
import { BUNDLED_MAPS } from '../map/bundledMaps.ts';
import { CityThreats, grew } from './cityThreats.ts';

// Expected values: `docs/design/ui-style.md`, section 94 (the table of the signs) and #1100.

const TICK_HZ = 10;
const ridge = BUNDLED_MAPS.find((m) => m.meta.name === 'ridge');
if (ridge === undefined) throw new Error('no map ridge');
const MAP: MapFile = ridge;
const base = devSnapshot(MAP, DEV_RULES, 30);
const node = (match: (n: MapFile['nodes'][number]) => boolean): number => {
  const found = MAP.nodes.find(match);
  if (found === undefined) throw new Error('the map lacks such a node');
  return found.id;
};
const city = node((n) => n.kind.startsWith('city'));
const other = node((n) => n.kind.startsWith('city') && n.id !== city);
const province = node((n) => n.kind === 'province');
const capital = node((n) => n.capital_of === 0);
const theirs = node((n) => n.capital_of === 1);

const intent = (target: number, more: Partial<IntentView> = {}): IntentView => ({
  id: `i${String(target)}`,
  owner: 1,
  kind: 'planned_move',
  origin: theirs,
  target,
  created_tick: 20,
  ...more,
});

interface What {
  readonly owners?: Readonly<Record<number, 0 | 1 | null>>;
  readonly intents?: readonly IntentView[];
  readonly fights?: readonly number[];
}

/** Everything is player 0's but what `owners` says. */
function shot(tick: number, { owners = {}, intents = [], fights = [] }: What = {}): SnapshotMsg {
  return {
    ...base,
    tick,
    view: {
      ...base.view,
      nodes: base.view.nodes.map((n) => ({
        ...n,
        owner: n.id in owners ? (owners[n.id] ?? null) : 0,
      })),
      intents: [...intents],
      fights: fights.map((at) => ({ node: at, edge: null }) as FightView),
    },
  };
}

const log = (): CityThreats => new CityThreats(0, MAP, TICK_HZ);
const kinds = (threats: CityThreats): Record<number, string> =>
  Object.fromEntries(threats.current.map((t) => [t.node, t.kind]));

describe('CityThreats', () => {
  it('a planned order of the enemy is a plan for as long as it stands, also at an empty city', () => {
    const threats = log();
    threats.onSnapshot(shot(100, { intents: [intent(city)] }), 1000);
    expect(threats.current).toEqual([
      expect.objectContaining({
        node: city,
        kind: 'plan',
        from: 100,
        at: 1000,
        since: 100,
        before: null,
      }),
    ]);
    threats.onSnapshot(shot(900, { intents: [intent(city)] }), 81_000);
    expect(threats.current[0]).toMatchObject({ kind: 'plan', from: 100, at: 1000 });
    // Cancelled: the sign goes.
    threats.onSnapshot(shot(901), 81_100);
    expect(threats.current).toEqual([]);
  });

  it('the arrow comes from the origin of the order, and stays with the order it shows', () => {
    const threats = log();
    const way = (from: number): number => {
      const [a, b] = [MAP.nodes[city], MAP.nodes[from]];
      return Math.atan2((b?.y ?? 0) - (a?.y ?? 0), (b?.x ?? 0) - (a?.x ?? 0));
    };
    const first = intent(city, { id: 'b', origin: theirs, created_tick: 30 });
    const older = intent(city, { id: 'a', origin: other, created_tick: 20 });
    threats.onSnapshot(shot(100, { intents: [first] }));
    threats.onSnapshot(shot(101, { intents: [older, first] }));
    expect(threats.current[0]?.way).toBeCloseTo(way(theirs));
    // That one is cancelled: the other one is still coming, the sign does not begin anew.
    threats.onSnapshot(shot(102, { intents: [older] }));
    expect(threats.current[0]).toMatchObject({ from: 100, kind: 'plan' });
    expect(threats.current[0]?.way).toBeCloseTo(way(other));
  });

  it('a fight lasts as long as it is in the view, not 6 s', () => {
    const threats = log();
    threats.onSnapshot(shot(100, { fights: [city] }));
    threats.onSnapshot(shot(100 + 20 * TICK_HZ, { fights: [city] }));
    expect(kinds(threats)).toEqual({ [city]: 'fight' });
    threats.onSnapshot(shot(301 + TICK_HZ));
    expect(kinds(threats)).toEqual({});
  });

  it('a city is taken for 6 s', () => {
    const threats = log();
    threats.onSnapshot(shot(100));
    threats.onSnapshot(shot(101, { owners: { [city]: 1 } }));
    expect(kinds(threats)).toEqual({ [city]: 'taken' });
    threats.onSnapshot(shot(101 + 6 * TICK_HZ - 1, { owners: { [city]: 1 } }));
    expect(kinds(threats)).toEqual({ [city]: 'taken' });
    threats.onSnapshot(shot(101 + 6 * TICK_HZ, { owners: { [city]: 1 } }));
    expect(kinds(threats)).toEqual({});
  });

  it('a city retaken or gone neutral is not taken', () => {
    const threats = log();
    threats.onSnapshot(shot(100));
    threats.onSnapshot(shot(101, { owners: { [city]: 1, [other]: null } }));
    expect(kinds(threats)).toEqual({ [city]: 'taken' });
    threats.onSnapshot(shot(110));
    expect(kinds(threats)).toEqual({});
  });

  it('a plan, its fight and the capture are one trouble; only the first two make it worse', () => {
    const threats = log();
    const aimed = [intent(city)];
    threats.onSnapshot(shot(100, { intents: aimed }));
    expect(threats.current.map(grew)).toEqual([true]);
    threats.onSnapshot(shot(150, { intents: aimed, fights: [city] }));
    expect(threats.current[0]).toMatchObject({
      kind: 'fight',
      from: 150,
      since: 100,
      before: 'plan',
    });
    expect(threats.current.map(grew)).toEqual([true]);
    // The fight is over, a second plan still stands: no new call.
    threats.onSnapshot(shot(200, { intents: aimed }));
    expect(threats.current[0]).toMatchObject({
      kind: 'plan',
      from: 200,
      since: 100,
      before: 'fight',
    });
    expect(threats.current.map(grew)).toEqual([false]);
    threats.onSnapshot(shot(210, { owners: { [city]: 1 } }));
    expect(threats.current[0]).toMatchObject({ kind: 'taken', since: 100 });
    expect(threats.current.map(grew)).toEqual([false]);
  });

  it('a province, the capital, an own order and a city of the enemy have no sign', () => {
    const threats = log();
    threats.onSnapshot(
      shot(100, {
        owners: { [other]: 1 },
        intents: [intent(province), intent(capital), intent(other), intent(city, { owner: 0 })],
        fights: [province, capital, other],
      }),
    );
    expect(threats.current).toEqual([]);
  });

  it('after a reconnect a danger that goes on does not begin anew, a city lost meanwhile has no sign', () => {
    const threats = log();
    threats.onSnapshot(shot(100, { fights: [city] }), 1000);
    threats.reset();
    threats.onSnapshot(shot(300, { owners: { [other]: 1 }, fights: [city] }), 21_000);
    expect(threats.current).toEqual([
      expect.objectContaining({ node: city, kind: 'fight', from: 100, at: 1000 }),
    ]);
  });

  it('wakes a listener for a threat, not for a quiet snapshot', () => {
    const threats = log();
    let woken = 0;
    const stop = threats.listen(() => woken++);
    threats.onSnapshot(shot(100));
    expect(woken).toBe(0);
    threats.onSnapshot(shot(101, { fights: [city] }));
    expect(woken).toBe(1);
    stop();
    threats.onSnapshot(shot(102, { fights: [city] }));
    expect(woken).toBe(1);
  });
});
