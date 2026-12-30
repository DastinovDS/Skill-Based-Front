import { describe, expect, it } from 'vitest';
import { arterySnapshot } from '../dev/arteryScene.ts';
import { BUNDLED_MAPS } from '../map/bundledMaps.ts';
import type { EventMsg, FightView, MapFile, SnapshotMsg } from '../protocol.gen.ts';
import { HINT_GAP_MS, HINT_SHOW_MS, HintCoach, type HintClock } from './hintCoach.svelte.ts';
import { HintWatcher } from './hints.ts';
import { hintMarks } from './hintSource.ts';
import { EMPTY_PROGRESS, type HintId, type TutorialProgress } from './progress.ts';

// The hints of a match (#806, #1092, docs/design/tutorial.md section 5) on a recorded view: the
// artery scene of the dev screen (player 0, the capital Stonegate is node 0, own cities 1, 2, 3, 6,
// 9). The expected hints and places are the triggers of section 5.
const MAP = BUNDLED_MAPS.find((m) => m.meta.name === 'artery') as MapFile;
const BASE = arterySnapshot(MAP);
const TICK_HZ = 10;

function at(tick: number, change: (view: SnapshotMsg['view']) => void = () => undefined) {
  const view = structuredClone(BASE.view);
  view.intents = []; // The scene shows enemy plans: they would bring H7 into every case.
  change(view);
  return { type: 'snapshot', tick, view } as const satisfies SnapshotMsg;
}

function event(kind: string, data: EventMsg['data'], tick = 100): EventMsg {
  return { type: 'event', tick, kind, data };
}

function fight(groups: string[], rounded: boolean): FightView {
  return {
    id: 'f1',
    node: 4,
    edge: null,
    point: null,
    attacker: 0,
    start_tick: 90,
    next_round_tick: 110,
    groups,
    enemy_units: 3,
    enemy_charged: 2,
    shots: [0, 0],
    losses: [0, 0],
    virtual_left: [0, 0],
    mute: [0, 0],
    last_round: rounded
      ? {
          tick: 100,
          shots: [1, 1],
          virtual: [0, 0],
          spent: [1, 1],
          losses: [0, 0],
          burned: [0, 0],
        }
      : null,
  };
}

function ids(watcher: HintWatcher): HintId[] {
  return watcher.ready().map((hint) => hint.id);
}

// docs/design/tutorial.md, section 8.1: what a card of a hint stands off (#1146). A line of four
// places, the own ones 0 and 1.
describe('what the player may click', () => {
  const line = {
    nodes: [0, 1, 2, 3].map((id) => ({ id, capital_of: id === 0 ? 0 : null })),
    edges: [0, 1, 2].map((id) => ({ id, a: id, b: id + 1 })),
  } as unknown as MapFile;
  const own = (location: SnapshotMsg['view']['groups'][number]['location']) =>
    at(10, (view) => {
      view.nodes = view.nodes.slice(0, 4).map((n, i) => ({ ...n, owner: i < 2 ? 0 : null }));
      view.groups = [{ id: 'g1', units: 2, charged: 0, mode: 'attack', order: null, location }];
    });

  it('a standing group: its place, then the own places and those a road away', () => {
    const watcher = new HintWatcher(line, 0, TICK_HZ);
    watcher.onSnapshot(own({ kind: 'node', node: 2 }));
    const { groups, roads, places } = watcher.own();
    expect([groups, roads, [...places].sort()]).toEqual([[2], [], [0, 1, 3]]);
  });

  it('a walking group: its road', () => {
    const watcher = new HintWatcher(line, 0, TICK_HZ);
    watcher.onSnapshot(own({ kind: 'edge', edge: 1, from_node: 1, progress: 500 }));
    const { groups, roads, places } = watcher.own();
    expect([groups, roads, [...places].sort()]).toEqual([[], [[1, 2]], [0, 1]]);
  });

  it('nothing before the first snapshot', () => {
    expect(new HintWatcher(line, 0, TICK_HZ).own()).toEqual({ groups: [], roads: [], places: [] });
  });
});

describe('the triggers of the hints', () => {
  it('H1: 5 s into the match, at the own capital', () => {
    const watcher = new HintWatcher(MAP, 0, TICK_HZ);
    watcher.onSnapshot(at(49));
    expect(ids(watcher)).toEqual([]);
    watcher.onSnapshot(at(50));
    expect(watcher.ready()).toEqual([{ id: 'H1', variant: null, node: 0, road: null, hud: null }]);
  });

  it('H2: the first own node over its capacity, while it is', () => {
    const watcher = new HintWatcher(MAP, 0, TICK_HZ);
    watcher.onSnapshot(at(10));
    expect(ids(watcher)).toEqual([]);
    watcher.onSnapshot(
      at(11, (view) => {
        (view.nodes[3] as { attrition_in: number | null }).attrition_in = 20;
      }),
    );
    expect(watcher.ready()).toMatchObject([{ id: 'H2', node: 3 }]);
    // The garrison moved out before the hint could show: nothing to say.
    watcher.onSnapshot(at(12));
    expect(ids(watcher)).toEqual([]);
  });

  it('H3: the first own charge_burned (the stance chip) or cp_burned (the CP gauge)', () => {
    const watcher = new HintWatcher(MAP, 0, TICK_HZ);
    watcher.onEvent(event('charge_burned', { player: 1, node: 21, charges: 1 }));
    expect(ids(watcher)).toEqual([]);
    watcher.onEvent(event('charge_burned', { player: 0, node: 0, charges: 1 }));
    watcher.onEvent(event('cp_burned', { player: 0, cp: 50 }));
    expect(watcher.ready()).toEqual([
      { id: 'H3', variant: 'charges', node: null, road: null, hud: 'stance' },
    ]);
    const cp = new HintWatcher(MAP, 0, TICK_HZ);
    cp.onEvent(event('cp_burned', { player: 0, cp: 50 }));
    expect(cp.ready()).toMatchObject([{ id: 'H3', variant: 'cp', hud: 'cp' }]);
  });

  it('H4: an own group joins a fight after its first round', () => {
    const watcher = new HintWatcher(MAP, 0, TICK_HZ);
    // The fight is first seen with two groups, before any round: they came together.
    watcher.onSnapshot(at(25, (view) => (view.fights = [fight(['g1', 'g2'], false)])));
    watcher.onSnapshot(at(26, (view) => (view.fights = [fight(['g1', 'g2', 'g3'], false)])));
    expect(ids(watcher)).toEqual([]);
    watcher.onSnapshot(at(30, (view) => (view.fights = [fight(['g1', 'g2', 'g3'], true)])));
    expect(ids(watcher)).toEqual([]);
    watcher.onSnapshot(at(34, (view) => (view.fights = [fight(['g1', 'g2', 'g3', 'g4'], true)])));
    expect(watcher.ready()).toMatchObject([{ id: 'H4', node: 4, road: null }]);
  });

  it('H4: the charge the plains take at contact is no round (DEC-45, #1083)', () => {
    const watcher = new HintWatcher(MAP, 0, TICK_HZ);
    const burned = (groups: string[]): FightView => ({
      ...fight(groups, false),
      last_round: {
        tick: 90, // the contact: `start_tick`
        shots: [0, 0],
        virtual: [0, 0],
        spent: [0, 0],
        losses: [0, 0],
        burned: [1, 0],
      },
    });
    watcher.onSnapshot(at(90, (view) => (view.fights = [burned(['g1'])])));
    watcher.onSnapshot(at(95, (view) => (view.fights = [burned(['g1', 'g2'])])));
    expect(ids(watcher)).not.toContain('H4');
  });

  it('H4 on a road points at the road', () => {
    const watcher = new HintWatcher(MAP, 0, TICK_HZ);
    const edge = MAP.edges[2];
    const onRoad = (groups: string[]): FightView => ({
      ...fight(groups, true),
      node: null,
      edge: 2,
    });
    watcher.onSnapshot(at(30, (view) => (view.fights = [onRoad(['g1'])])));
    watcher.onSnapshot(at(31, (view) => (view.fights = [onRoad(['g1', 'g2'])])));
    expect(watcher.ready()).toMatchObject([{ id: 'H4', node: null, road: [edge?.a, edge?.b] }]);
  });
});

/** A clock the test moves by hand. */
function fakeClock() {
  let now = 0;
  let timers: { at: number; run: () => void; id: number }[] = [];
  let next = 0;
  const clock: HintClock = {
    now: () => now,
    setTimeout: (run, ms) => {
      next += 1;
      timers.push({ at: now + ms, run, id: next });
      return next;
    },
    clearTimeout: (handle) => {
      timers = timers.filter((t) => t.id !== handle);
    },
  };
  const advance = (ms: number): void => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.run();
  };
  return { clock, advance };
}

/** The progress of the browser, kept in memory as `TutorialProgressState` keeps it. */
function memoryProgress(start: Partial<TutorialProgress> = {}) {
  const progress = {
    current: { ...EMPTY_PROGRESS, ...start } as TutorialProgress,
    hintShown(id: HintId): void {
      if (!this.current.hints.includes(id)) {
        this.current = { ...this.current, hints: [...this.current.hints, id] };
      }
    },
    turnHintsOff(): void {
      this.current = { ...this.current, hintsOff: true };
    },
  };
  return progress;
}

/** A coach whose card finds a spot at once, as on a page with room. */
class RoomyCoach extends HintCoach {
  override onMessage(msg: Parameters<HintCoach['onMessage']>[0]): void {
    super.onMessage(msg);
    this.shown(this.seq);
  }

  override onHeld(group: string): void {
    super.onHeld(group);
    this.shown(this.seq);
  }
}

function coachWith(progress = memoryProgress()) {
  const { clock, advance } = fakeClock();
  const coach = new RoomyCoach(new HintWatcher(MAP, 0, TICK_HZ), progress, clock);
  return { coach, progress, advance };
}

/** A coach whose card the test places itself: `shown` for a free spot, `noSpot` for none. */
function crowdedWith(progress = memoryProgress({ hints: ['H1'] })) {
  const { clock, advance } = fakeClock();
  const coach = new HintCoach(new HintWatcher(MAP, 0, TICK_HZ), progress, clock);
  const full = (): void => {
    coach.noSpot(coach.seq);
  };
  const free = (): void => {
    coach.shown(coach.seq);
  };
  return { coach, progress, advance, full, free };
}

// docs/design/tutorial.md, section 8.1, "A hint waits": with no spot a hint is not shown and not
// seen; it shows when a spot appears and its reason still holds.
describe('a hint with no free spot', () => {
  const uncharged = (view: SnapshotMsg['view']): void => {
    view.groups = [
      {
        id: 'g9',
        units: 2,
        charged: 1,
        mode: 'attack',
        order: null,
        location: { kind: 'node', node: 1 },
      },
    ];
  };
  const recruited = event('recruited', { player: 0, node: 1, group: 'g9' });

  it('waits unseen, and shows when a spot appears', () => {
    const { coach, progress, full, free } = crowdedWith();
    coach.onMessage(recruited);
    coach.onMessage(at(60, uncharged));
    expect(coach.candidate?.id).toBe('H9');
    full();
    coach.onMessage(at(61, uncharged));
    expect(coach.current).toBeNull();
    expect(progress.current.hints).toEqual(['H1']);
    free();
    expect(coach.current).toMatchObject({ id: 'H9', node: 1 });
    expect(progress.current.hints).toEqual(['H1', 'H9']);
  });

  it('is let go when its reason is gone, and shows at its next case', () => {
    const { coach, progress, full, free } = crowdedWith();
    coach.onMessage(recruited);
    coach.onMessage(at(60, uncharged));
    full();
    coach.onMessage(at(70, (view) => (view.groups = [])));
    expect(coach.candidate).toBeNull();
    free();
    expect(coach.current).toBeNull();
    expect(progress.current.hints).toEqual(['H1']);
    coach.onMessage(recruited);
    coach.onMessage(at(80, uncharged));
    free();
    expect(coach.current?.id).toBe('H9');
  });

  it('does not hold up one that has a spot, and is tried again after it', () => {
    const { coach, advance, full, free } = crowdedWith();
    coach.onMessage(recruited);
    coach.onMessage(event('starvation', { player: 0, node: 1, warehouse: 1, units: 0 }));
    const both = (view: SnapshotMsg['view']): void => {
      uncharged(view);
      view.nodes = view.nodes.map((n) => (n.id === 1 ? { ...n, starve_in: 50 } : n));
    };
    coach.onMessage(at(60, both));
    expect(coach.candidate?.id).toBe('H8'); // the more urgent first
    full();
    expect(coach.candidate?.id).toBe('H9');
    free();
    expect(coach.current?.id).toBe('H9');
    coach.close();
    advance(HINT_GAP_MS);
    coach.onMessage(at(70, both));
    expect(coach.candidate?.id).toBe('H8');
  });

  it('a new case is tried before those that wait, which take turns', () => {
    const { coach, full } = crowdedWith();
    coach.onMessage(recruited);
    coach.onMessage(at(60, uncharged));
    full();
    expect(coach.candidate?.id).toBe('H9'); // nothing else to try
    coach.onMessage(event('cp_burned', { player: 0, cp: 50 }));
    coach.onMessage(at(61, uncharged));
    expect(coach.candidate?.id).toBe('H3');
    full();
    expect(coach.candidate?.id).toBe('H9');
    full();
    expect(coach.candidate?.id).toBe('H3');
  });

  it('full CP wait while the CP have not been spent', () => {
    const { coach, full } = crowdedWith();
    const cp = (value: number) => (view: SnapshotMsg['view']) => {
      view.me.cp = value;
    };
    coach.onMessage(event('cp_burned', { player: 0, cp: 50 }));
    coach.onMessage(at(60, cp(1000)));
    full();
    coach.onMessage(at(61, cp(1000)));
    expect(coach.candidate?.id).toBe('H3');
    coach.onMessage(at(62, cp(900)));
    expect(coach.candidate).toBeNull();
  });

  it('a card that stands and loses its spot goes for good', () => {
    const { coach, progress, advance, free } = crowdedWith(memoryProgress());
    coach.onMessage(at(50));
    free();
    coach.lost(coach.seq);
    expect(coach.current).toBeNull();
    expect(progress.current.hints).toEqual(['H1']);
    advance(HINT_GAP_MS);
    coach.onMessage(at(60));
    expect(coach.candidate).toBeNull();
  });
});

describe('the hint coach', () => {
  it('shows a hint once, closes it after 12 s, and keeps it shown in the progress', () => {
    const { coach, progress, advance } = coachWith();
    coach.onMessage(at(50));
    expect(coach.current?.id).toBe('H1');
    expect(progress.current.hints).toEqual(['H1']);
    advance(HINT_SHOW_MS - 1);
    expect(coach.current?.id).toBe('H1');
    advance(1);
    expect(coach.current).toBeNull();
    advance(HINT_GAP_MS);
    coach.onMessage(at(60));
    expect(coach.current).toBeNull();
    // A reload: a new coach on the same progress never shows it again.
    const again = coachWith(progress);
    again.coach.onMessage(at(70));
    expect(again.coach.current).toBeNull();
  });

  it('the time stands still while the card is held, then runs on', () => {
    const { coach, advance } = coachWith();
    coach.onMessage(at(50));
    advance(10_000);
    coach.hold(true);
    advance(60_000);
    expect(coach.current?.id).toBe('H1');
    coach.hold(false);
    advance(HINT_SHOW_MS - 10_000 - 1);
    expect(coach.current?.id).toBe('H1');
    advance(1);
    expect(coach.current).toBeNull();
  });

  it('one hint at a time: a case that comes while a card stands waits for its next one', () => {
    const { coach, advance } = coachWith();
    coach.onMessage(at(50));
    coach.onMessage(event('cp_burned', { player: 0, cp: 50 }));
    coach.onMessage(at(51));
    expect(coach.current?.id).toBe('H1');
    coach.close();
    advance(HINT_GAP_MS);
    coach.onMessage(at(52));
    expect(coach.current).toBeNull();
    coach.onMessage(event('cp_burned', { player: 0, cp: 50 }));
    coach.onMessage(at(53));
    expect(coach.current).toMatchObject({ id: 'H3', variant: 'cp' });
  });

  it('two first cases at once: the more urgent one, the other at its next case', () => {
    const { coach, progress, advance } = coachWith(memoryProgress({ hints: ['H1'] }));
    // The recruit comes first on the wire, the starvation is the more urgent one.
    coach.onMessage(event('recruited', { player: 0, node: 1, group: '7' }));
    coach.onMessage(event('starvation', { player: 0, node: 3, warehouse: 1, units: 0 }));
    coach.onMessage(at(60));
    expect(coach.current).toMatchObject({ id: 'H8', node: 3 });
    coach.close();
    advance(HINT_GAP_MS);
    coach.onMessage(at(80));
    expect(coach.current).toBeNull();
    coach.onMessage(event('recruited', { player: 0, node: 2, group: '8' }));
    coach.onMessage(at(81));
    expect(coach.current).toMatchObject({ id: 'H9', node: 2 });
    expect(progress.current.hints).toEqual(['H1', 'H8', 'H9']);
  });

  it('H9: only the first recruit of the account, and only an own one', () => {
    const { coach, advance, progress } = coachWith(memoryProgress({ hints: ['H1'] }));
    coach.onMessage(event('recruited', { player: 1, node: 21, group: '1' }));
    coach.onMessage(at(60));
    expect(coach.current).toBeNull();
    coach.onMessage(event('recruited', { player: 0, node: 1, group: '2' }));
    coach.onMessage(at(61));
    expect(coach.current).toMatchObject({ id: 'H9', node: 1 });
    coach.close();
    advance(HINT_GAP_MS);
    coach.onMessage(event('recruited', { player: 0, node: 1, group: '3' }));
    coach.onMessage(at(90));
    expect(coach.current).toBeNull();
    expect(progress.current.hints).toEqual(['H1', 'H9']);
  });

  it('H6: a refused order to a group in a fight, at the fight', () => {
    const { coach } = coachWith(memoryProgress({ hints: ['H1'] }));
    coach.onMessage(at(60, (view) => (view.fights = [fight(['g1'], true)])));
    coach.onHeld('g2');
    expect(coach.current).toBeNull();
    coach.onHeld('g1');
    expect(coach.current).toMatchObject({ id: 'H6', node: 4 });
  });

  it('H7: an enemy planned order, at its target; an own one is none', () => {
    const intent = (owner: 0 | 1) =>
      ({ id: 'i1', owner, kind: 'planned_move', origin: 21, target: 2, created_tick: 50 }) as const;
    const watcher = new HintWatcher(MAP, 0, TICK_HZ);
    watcher.onSnapshot(at(10, (view) => (view.intents = [intent(0)])));
    expect(ids(watcher)).toEqual([]);
    watcher.onSnapshot(at(11, (view) => (view.intents = [intent(1)])));
    expect(watcher.ready()).toMatchObject([{ id: 'H7', node: 2 }]);
  });

  it('"Turn off hints" closes the hint and no other shows', () => {
    const { coach, progress, advance } = coachWith();
    coach.onMessage(at(50));
    coach.turnOff();
    expect(coach.current).toBeNull();
    expect(progress.current.hintsOff).toBe(true);
    advance(HINT_GAP_MS);
    coach.onMessage(event('cp_burned', { player: 0, cp: 50 }));
    coach.onMessage(at(60));
    expect(coach.current).toBeNull();
  });

  it('respects hints turned off before the match', () => {
    const { coach } = coachWith(memoryProgress({ hintsOff: true }));
    coach.onMessage(at(50));
    expect(coach.current).toBeNull();
  });

  it('H4 never shows once its Advanced chapter is done', () => {
    const grow = (coach: HintCoach): void => {
      coach.onMessage(at(100, (view) => (view.fights = [fight(['g1'], true)])));
      coach.onMessage(at(101, (view) => (view.fights = [fight(['g1', 'g2'], true)])));
    };
    const taught = coachWith(memoryProgress({ hints: ['H1'], done: ['group-orders'] }));
    grow(taught.coach);
    expect(taught.coach.current).toBeNull();

    const fresh = coachWith(memoryProgress({ hints: ['H1'] }));
    grow(fresh.coach);
    expect(fresh.coach.current?.id).toBe('H4');
  });

  it('the map rings the place of a hint, wide for capacity and fights', () => {
    const h2 = { id: 'H2', variant: null, node: 3, road: null, hud: null } as const;
    expect(hintMarks(h2, 1, 0).nodes).toEqual([{ id: 3, ring: true }]);
    expect(hintMarks({ ...h2, id: 'H8' }, 1, 0).nodes).toEqual([{ id: 3, ring: true }]);
    const h1 = { ...h2, id: 'H1', node: 0 } as const;
    expect(hintMarks(h1, 2, 0).nodes).toEqual([{ id: 0, ring: false }]);
    const h3 = { id: 'H3', variant: 'cp', node: null, road: null, hud: 'cp' } as const;
    expect(hintMarks(h3, 3, 0)).toMatchObject({ nodes: [], roads: [] });
  });
});
