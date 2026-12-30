// The tutorial on the client (#806, docs/design/tutorial.md section 7.7): the chapter files and
// their texts, the gate of each beat (section 4.9), the allow matcher (section 7.3, the server's
// `pattern_matches`), the coach on recorded `tutorial` streams, the progress (section 7.8).
// Expected values come from tutorial.md, not from the code.
import { describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en.ts';
import type { Chapter, ChapterId, Command, MapFile, TutorialMsg, UiFlag } from '../protocol.gen.ts';
import { commandAllowed, type AllowContext } from './allow.ts';
import {
  ADVANCED_CHAPTERS,
  chapterMap,
  chapterOf,
  CHAPTER_IDS,
  GOAL_COUNT,
  MAIN_CHAPTERS,
  nodeNamed,
} from './chapters.ts';
import { BEAT_FALLBACK_MS, LET_GO_MS, standingOrders, TutorialCoach } from './coach.svelte.ts';
import { allowOf, FULL_GATE, gateOf, UI_FLAGS } from './gate.ts';
import {
  defaultSeat,
  EMPTY_PROGRESS,
  fromWire,
  offerAllowed,
  sealStates,
  toFlags,
  wayOn,
  type TutorialProgress,
} from './progress.ts';
import { richText } from './rich.ts';

/**
 * Chapter IV with the failure beat of the earlier rounds: no chapter has one since review 5 (#1054:
 * the head-on attack is the main path), but the client keeps the mechanism.
 */
function withFailure(): Chapter {
  const attack = chapterOf('attack');
  return {
    ...attack,
    fails: [
      {
        id: 'F',
        on: { event: 'fight_ended', node: 'Ashwood', winner: 'enemy' },
        pause: 'continue',
        ui: ['planned'],
        allow: [{ move: { from: 'Fernhold', to: 'Ashwood', planned: true } }],
        mark: [{ node: 'Fernhold' }],
      },
    ],
  };
}

const KEYS = {
  label: (action: string) => action.toUpperCase().slice(0, 1),
  shift: 'Shift',
  esc: 'Esc',
};

describe('chapter files and texts', () => {
  it('bundles the seven chapters with their maps', () => {
    expect(CHAPTER_IDS).toHaveLength(7);
    for (const id of CHAPTER_IDS) {
      const chapter = chapterOf(id);
      expect(chapter.id).toBe(id);
      expect(chapterMap(chapter).meta.name).toBe(chapter.map);
    }
  });

  it('has the texts of every beat in the dictionary, and no text of a beat that is not there', () => {
    const keys = Object.keys(en);
    const META = /^(name|why|length|goal\d)$/;
    for (const id of CHAPTER_IDS) {
      const chapter = chapterOf(id);
      // A focus beat (review 4, P5) has no card and no text.
      const beats = [...chapter.beats, ...(chapter.fails ?? [])].filter((b) => b.focus == null);
      const want = new Set<string>();
      for (const beat of beats) {
        want.add(`tutorial.${id}.${beat.id}`);
      }
      for (const key of want) expect(keys, key).toContain(key);
      // Back: every key of the chapter is a beat text, an action line of a beat, or the chapter's own words.
      const ids = new Set(beats.map((b) => b.id));
      for (const key of keys.filter((k) => k.startsWith(`tutorial.${id}.`))) {
        const rest = key.slice(`tutorial.${id}.`.length);
        if (META.test(rest)) continue;
        const beat = rest.split('.')[0] ?? '';
        expect(ids.has(beat), `${key} names no beat of ${id}`).toBe(true);
        expect(want.has(key) || key.endsWith('.act'), key).toBe(true);
      }
      for (let i = 1; i <= GOAL_COUNT[id]; i++)
        expect(keys).toContain(`tutorial.${id}.goal${String(i)}`);
      // The Seal has no lessons since the attention review (#1075): a `lessonN` key names no beat.
      for (const meta of ['name', 'why', 'length']) {
        expect(keys).toContain(`tutorial.${id}.${meta}`);
      }
    }
  });

  it('names only places of its map', () => {
    for (const id of CHAPTER_IDS) {
      const chapter = chapterOf(id);
      const map = chapterMap(chapter);
      for (const beat of [...chapter.beats, ...(chapter.fails ?? [])]) {
        for (const mark of [...(beat.mark ?? []), ...(beat.subject ?? [])]) {
          for (const [kind, name] of Object.entries(mark)) {
            if (name === null || ['hud', 'menu', 'stance', 'click', 'ring'].includes(kind))
              continue;
            for (const one of [name].flat())
              expect(nodeNamed(map, String(one)), `${id} ${beat.id} ${String(one)}`).toBeDefined();
          }
        }
        for (const area of beat.areas ?? [])
          for (const name of area.nodes) expect(nodeNamed(map, name)).toBeDefined();
      }
    }
  });
});

describe('card text', () => {
  it('cuts bold words, keys, the mouse and the amber sign', () => {
    expect(
      richText('Press {cancel_key}: **the army** turns back {click} {warn_sign}.', KEYS),
    ).toEqual([
      { kind: 'text', text: 'Press ' },
      { kind: 'key', text: 'C' },
      { kind: 'text', text: ': ' },
      { kind: 'bold', text: 'the army' },
      { kind: 'text', text: ' turns back ' },
      { kind: 'mouse' },
      { kind: 'text', text: ' ' },
      { kind: 'warn' },
      { kind: 'text', text: '.' },
    ]);
    expect(richText('{shift}-click {unknown}', KEYS)).toEqual([
      { kind: 'key', text: 'Shift' },
      { kind: 'text', text: '-click {unknown}' },
    ]);
  });
});

describe('gate (section 4.9)', () => {
  const flags = (id: Parameters<typeof chapterOf>[0], beat: string | null): UiFlag[] =>
    [...gateOf(chapterOf(id), beat)].sort();

  it('starts a chapter with the HUD of the chapters before it', () => {
    expect(flags('units', null)).toEqual([]);
    expect(flags('units', '1')).toEqual([]);
    expect(flags('economy', null)).toEqual(['terrainMode']);
    expect(flags('building', null)).toEqual(
      ['cp', 'notices', 'supply', 'terrainMode', 'warehouse'].sort(),
    );
    expect(flags('defence', null)).not.toContain('clock');
    expect(flags('defence', null)).toContain('vp');
  });

  it('unlocks each piece at its beat', () => {
    expect(flags('units', '6')).not.toContain('terrainMode');
    expect(flags('units', '7')).toContain('terrainMode');
    expect(flags('economy', '1')).toEqual(['cp', 'notices', 'terrainMode'].sort());
    expect(flags('economy', '2')).toContain('supply');
    expect(flags('economy', '2')).not.toContain('warehouse');
    expect(flags('economy', '3')).toContain('warehouse');
    expect(flags('building', '1')).toContain('buildings');
    expect(flags('building', '2')).not.toContain('recruit');
    expect(flags('building', '3')).toContain('recruit');
    expect(flags('building', '5')).not.toContain('factories');
    expect(flags('building', '6')).toContain('factories');
    expect(flags('building', '6')).not.toContain('stance');
    expect(flags('building', '7')).toContain('stance');
    expect(flags('attack', '6')).not.toContain('planned');
    expect(flags('attack', '7')).toContain('planned');
    expect(flags('attack', '9')).not.toContain('vp');
    expect(flags('attack', '10')).toEqual(expect.arrayContaining(['vp', 'clock']));
    // The clock stays to the end of chapter IV (review 5) and never carries over.
    expect(flags('attack', '11')).toEqual(expect.arrayContaining(['vp', 'clock']));
    expect(flags('defence', null)).not.toContain('terrainMarks');
    expect(flags('defence', '1')).toContain('terrainMarks');
    expect(flags('defence', '4')).toEqual(expect.arrayContaining(['alerts', 'fort']));
    expect(flags('group-orders', '1')).toContain('groupSelect');
  });

  it('shows everything outside a chapter', () => {
    expect([...FULL_GATE].sort()).toEqual([...UI_FLAGS].sort());
    expect(UI_FLAGS).toHaveLength(17);
  });

  it('keeps the allow of the beat before a beat that has none', () => {
    const units = chapterOf('units');
    expect(allowOf(units, null)).toEqual([]);
    expect(allowOf(units, '2')).toBe(units.beats[0].allow);
    expect(allowOf(units, '3')).toEqual([]);
    const failing = withFailure();
    expect(allowOf(failing, 'F')).toBe(failing.fails?.[0]?.allow);
  });
});

describe('allow matcher (section 7.3)', () => {
  function context(map: MapFile, at: Record<string, string | null>): AllowContext {
    return {
      map,
      groupNode: (group) => {
        const name = at[group];
        return name == null ? null : (nodeNamed(map, name) ?? null);
      },
    };
  }
  const id = (map: MapFile, name: string): number => {
    const found = nodeNamed(map, name);
    if (found === undefined) throw new Error(name);
    return found;
  };
  const move = (group: string, dest: number, planned = false): Command => ({
    type: 'move',
    group,
    dest,
    planned,
    bonus: planned ? 1 : 0,
  });

  it('chapter I: the one move of the beat, ordinary only', () => {
    const units = chapterOf('units');
    const map = chapterMap(units);
    const ctx = context(map, { g: 'Highhold' });
    const allow = allowOf(units, '1');
    expect(commandAllowed(allow, [0], move('g', id(map, 'Ashford')), ctx)).toBe(true);
    expect(commandAllowed(allow, [0], move('g', id(map, 'Ashford'), true), ctx)).toBe(false);
    expect(commandAllowed(allow, [0], move('g', id(map, 'Reedwick')), ctx)).toBe(false);
    expect(commandAllowed(allow, [0], { type: 'recruit', node: id(map, 'Highhold') }, ctx)).toBe(
      false,
    );
    expect(commandAllowed(allow, [0], { type: 'merge', groups: ['g', 'h'] }, ctx)).toBe(false);
    // Leaving is always allowed; a beat that allows nothing allows nothing else.
    expect(commandAllowed([], [], { type: 'forfeit' }, ctx)).toBe(true);
    expect(commandAllowed(allowOf(units, '3'), [], move('g', id(map, 'Ashford')), ctx)).toBe(false);
  });

  it('chapter I.4: the move twice and the cancel once, counted by the server', () => {
    const units = chapterOf('units');
    const map = chapterMap(units);
    const allow = allowOf(units, '4');
    const there = context(map, { g: 'Ashford' });
    const marching = context(map, { g: null });
    expect(commandAllowed(allow, [0, 0], move('g', id(map, 'Elmstead')), there)).toBe(true);
    expect(commandAllowed(allow, [2, 0], move('g', id(map, 'Elmstead')), there)).toBe(false);
    expect(commandAllowed(allow, [1, 0], { type: 'cancel_order', group: 'g' }, marching)).toBe(
      true,
    );
    expect(commandAllowed(allow, [1, 1], { type: 'cancel_order', group: 'g' }, marching)).toBe(
      false,
    );
    // A group on a road stands nowhere: a move "from Ashford" is not its.
    expect(commandAllowed(allow, [0, 0], move('g', id(map, 'Elmstead')), marching)).toBe(false);
  });

  it('chapter IV.1 takes the head-on attack, IV.7 only the plan, IV.11 either', () => {
    const attack = chapterOf('attack');
    const map = chapterMap(attack);
    const ctx = context(map, { g: 'Fernhold' });
    const ashwood = id(map, 'Ashwood');
    expect(commandAllowed(allowOf(attack, '1'), [0], move('g', ashwood), ctx)).toBe(true);
    expect(commandAllowed(allowOf(attack, '1'), [0], move('g', ashwood, true), ctx)).toBe(false);
    expect(commandAllowed(allowOf(attack, '7'), [0], move('g', ashwood), ctx)).toBe(false);
    expect(commandAllowed(allowOf(attack, '7'), [0], move('g', ashwood, true), ctx)).toBe(true);
    // The wait for the refill (IV.6) allows nothing.
    expect(commandAllowed(allowOf(attack, '6'), [0], move('g', ashwood, true), ctx)).toBe(false);
    const actx = context(map, { g: 'Ashwood' });
    const storm = id(map, 'Stormcrown');
    expect(commandAllowed(allowOf(attack, '11'), [0], move('g', storm), actx)).toBe(true);
    expect(commandAllowed(allowOf(attack, '11'), [0], move('g', storm, true), actx)).toBe(true);
  });

  it('builds, recruits, stances, forts, and group orders by their places', () => {
    const building = chapterOf('building');
    const bmap = chapterMap(building);
    const ctx = context(bmap, {});
    expect(
      commandAllowed(
        allowOf(building, '5'),
        [0],
        { type: 'build_factory', node: id(bmap, 'Millbrook') },
        ctx,
      ),
    ).toBe(true);
    expect(
      commandAllowed(
        allowOf(building, '5'),
        [0],
        { type: 'build_factory', node: id(bmap, 'Fernhill') },
        ctx,
      ),
    ).toBe(false);
    expect(
      commandAllowed(
        allowOf(building, '1'),
        [0],
        { type: 'build_barracks', node: id(bmap, 'Millbrook') },
        ctx,
      ),
    ).toBe(false);
    expect(
      commandAllowed(
        allowOf(building, '1'),
        [0],
        { type: 'build_barracks', node: id(bmap, 'Fernhill') },
        ctx,
      ),
    ).toBe(true);
    expect(
      commandAllowed(
        allowOf(building, '3'),
        [0],
        { type: 'recruit', node: id(bmap, 'Fernhill') },
        ctx,
      ),
    ).toBe(true);
    expect(
      commandAllowed(
        allowOf(building, '3'),
        [1],
        { type: 'recruit', node: id(bmap, 'Fernhill') },
        ctx,
      ),
    ).toBe(false);
    // III.7 takes every stance (review 6: War was locked and players asked why).
    expect(
      commandAllowed(allowOf(building, '7'), [0], { type: 'set_stance', stance: 'economy' }, ctx),
    ).toBe(true);
    expect(
      commandAllowed(allowOf(building, '7'), [0], { type: 'set_stance', stance: 'war' }, ctx),
    ).toBe(true);

    const defence = chapterOf('defence');
    const dmap = chapterMap(defence);
    const flatford = id(dmap, 'Flatford');
    const road = (a: number, b: number): number =>
      dmap.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))?.id ?? -1;
    const dctx = context(dmap, {});
    expect(
      commandAllowed(
        allowOf(defence, '4'),
        [0],
        { type: 'fortify_road', node: flatford, edge: road(flatford, id(dmap, 'Eastfield')) },
        dctx,
      ),
    ).toBe(true);
    expect(
      commandAllowed(
        allowOf(defence, '4'),
        [0],
        { type: 'fortify_road', node: flatford, edge: road(flatford, id(dmap, 'Millbrook')) },
        dctx,
      ),
    ).toBe(false);

    const group = chapterOf('group-orders');
    const gmap = chapterMap(group);
    const gctx = context(gmap, { a: 'Lowfield', b: 'Fernhold', c: 'Highhold' });
    const ashwood = id(gmap, 'Ashwood');
    const order = (groups: [string, ...string[]], planned = false): Command => ({
      type: 'group_move',
      groups,
      dest: ashwood,
      planned,
      bonus: 0,
    });
    expect(commandAllowed(allowOf(group, '1'), [0], order(['a', 'b']), gctx)).toBe(true);
    expect(commandAllowed(allowOf(group, '1'), [0], order(['b', 'a']), gctx)).toBe(true);
    expect(commandAllowed(allowOf(group, '1'), [0], order(['a', 'c']), gctx)).toBe(false);
    expect(commandAllowed(allowOf(group, '1'), [0], order(['a', 'b'], true), gctx)).toBe(false);
    expect(commandAllowed(allowOf(group, '1'), [0], move('a', ashwood), gctx)).toBe(false);
  });
});

describe('coach on recorded tutorial streams', () => {
  const msg = (
    chapter: TutorialMsg['chapter'],
    beat: string | null,
    paused: boolean,
    used: number[] = [],
    done = false,
    tick = 0,
    clock_end: number | null = null,
    by_clock = false,
    ended = false,
  ): TutorialMsg => ({
    type: 'tutorial',
    chapter,
    beat,
    paused,
    used,
    done,
    tick,
    clock_end,
    by_clock,
    ended,
  });

  function coachOf(
    id: Parameters<typeof chapterOf>[0] | Chapter,
    at: Record<string, string | null> = {},
  ) {
    const chapter = typeof id === 'string' ? chapterOf(id) : id;
    const map = chapterMap(chapter);
    let resumed = 0;
    const coach = new TutorialCoach(chapter, {
      resume: () => {
        resumed += 1;
      },
      context: {
        map,
        groupNode: (g) => {
          const name = at[g];
          return name == null ? null : (nodeNamed(map, name) ?? null);
        },
      },
    });
    // The map has drawn the chapter's first tick: the beats of tick 0 show at once.
    coach.onRender(0);
    return { coach, map, resumed: () => resumed };
  }

  const NOTHING = { group: null, menu: null, fort: null, stance: false };

  it('goes back to I.1 when the group is let go, and not when an order let it go', () => {
    vi.useFakeTimers();
    const { coach, map } = coachOf('units', { g: 'Highhold' });
    const highhold = { node: nodeNamed(map, 'Highhold') ?? -1 };
    coach.onMessage(msg('units', '1', true, [0]));
    coach.onSelection(highhold);
    // Let go and taken again at once: nothing changes.
    coach.onSelection(null);
    coach.onSelection(highhold);
    vi.advanceTimersByTime(LET_GO_MS);
    expect(coach.current.card?.id).toBe('2');
    coach.onSelection(null);
    vi.advanceTimersByTime(LET_GO_MS);
    expect(coach.current.card?.id).toBe('1');
    // The order lets the group go: the card goes with the answer of the server and stays away.
    coach.onSelection(highhold);
    coach.onSelection(null);
    coach.onMessage(msg('units', '1', false, [1]));
    vi.advanceTimersByTime(LET_GO_MS);
    expect(coach.current.card).toBeNull();
    vi.useRealTimers();
  });

  it('walks chapter I: a selection starts I.2, a click goes on, the cancel is allowed in I.4', () => {
    const { coach, map, resumed } = coachOf('units', { g: 'Highhold' });
    const at = (name: string): number => nodeNamed(map, name) ?? -1;
    expect(coach.current.card).toBeNull();
    coach.onMessage(msg('units', '1', true, [0]));
    expect(coach.current.card?.id).toBe('1');
    expect(coach.current.card?.step).toBe(1);
    expect(coach.current.card?.steps).toBe(8);
    expect(coach.current.card?.canContinue).toBe(false);
    expect(coach.current.paused).toBe(true);
    expect(coach.current.gate.size).toBe(0);
    // A selection elsewhere does nothing; the army's group starts the UI beat I.2.
    coach.onSelection({ node: at('Ashford') });
    expect(coach.current.card?.id).toBe('1');
    coach.onSelection({ node: at('Highhold') });
    expect(coach.current.card?.id).toBe('2');
    expect(coach.current.card?.step).toBe(2);
    expect(coach.current.paused).toBe(true);
    const march = { type: 'move', group: 'g', planned: false, bonus: 0 } as const;
    expect(coach.allows({ ...march, dest: at('Ashford') })).toBe(true);
    // The move accepted: the card and its marks go while the group walks (review 4, P2).
    coach.onMessage(msg('units', '1', false, [1]));
    expect(coach.current.card).toBeNull();
    expect(coach.current.paused).toBe(false);
    // Ashford taken: I.3, a stop.
    coach.onMessage(msg('units', '3', true, []));
    expect(coach.current.card?.id).toBe('3');
    expect(coach.current.card?.canContinue).toBe(true);
    coach.continue();
    expect(resumed()).toBe(1);
    coach.onMessage(msg('units', '4', true, [0, 0]));
    expect(coach.current.card?.id).toBe('4');
    expect(coach.allows({ type: 'cancel_order', group: 'g' })).toBe(true);
    // The move stands: the card goes; called back, it comes again; sent again, it goes.
    coach.onMessage(msg('units', '4', false, [1, 0]));
    expect(coach.current.card).toBeNull();
    coach.onMessage(msg('units', '4', false, [1, 1]));
    expect(coach.current.card?.id).toBe('4');
    expect(coach.allows({ type: 'cancel_order', group: 'g' })).toBe(false);
    coach.onMessage(msg('units', '4', false, [2, 1]));
    expect(coach.current.card).toBeNull();
    // I.7 names the three terrains at once, on the map; the card has one page.
    coach.onMessage(msg('units', '7', true, [0]));
    expect(coach.current.card?.areas.map((a) => a.word)).toEqual(['plains', 'forest', 'mountains']);
    expect(coach.shows('terrainMode')).toBe(true);
    // The last stop, then the goal: the match ends, the Seal shows at once.
    coach.onMessage(msg('units', '8', true, []));
    coach.onMessage(msg('units', '8', false, [], true));
    expect(coach.sealed).toBe(false);
    coach.finish();
    expect(coach.sealed).toBe(true);
  });

  it('moves the marks of an order to the next click and back (#1092)', () => {
    const { coach, map } = coachOf('units', { g: 'Ashford' });
    const at = (name: string): number => nodeNamed(map, name) ?? -1;
    coach.onMessage(msg('units', '4', true, [0, 0]));
    const { seq } = coach.current;
    expect(coach.current.card?.marks).toMatchObject([{ group: 'Ashford' }]);
    // The card keeps clear of the clicks to come too.
    expect(coach.current.card?.allMarks).toHaveLength(3);
    coach.onFacts({ ...NOTHING, group: at('Highhold') });
    expect(coach.current.card?.click).toBe(1);
    coach.onFacts({ ...NOTHING, group: at('Ashford') });
    expect(coach.current.card?.marks).toMatchObject([
      { node: 'Elmstead' },
      { order: ['Ashford', 'Elmstead'] },
    ]);
    // Let go again: the first click is asked for again. It stays one card all along.
    coach.onFacts(NOTHING);
    expect(coach.current.card?.marks).toMatchObject([{ group: 'Ashford' }]);
    expect(coach.current.seq).toBe(seq);
  });

  it('moves the marks through a menu, the pick of a road and the stance menu', () => {
    const fort = coachOf('defence');
    fort.coach.onMessage(msg('defence', '4', true, [0]));
    const flatford = nodeNamed(fort.map, 'Flatford') ?? -1;
    expect(fort.coach.current.card?.marks).toMatchObject([{ node: 'Flatford' }]);
    expect(fort.coach.menuMarks()).toEqual([]);
    fort.coach.onFacts({ ...NOTHING, menu: flatford });
    expect(fort.coach.menuMarks()).toEqual([{ item: 'fortify', node: flatford }]);
    fort.coach.onFacts({ ...NOTHING, fort: flatford });
    expect(fort.coach.current.card?.marks).toMatchObject([{ order: ['Eastfield', 'Flatford'] }]);
    const { coach } = coachOf('building');
    coach.onMessage(msg('building', '7', true, [0]));
    expect([coach.hudMarks(), coach.stanceMark()]).toEqual([['stance'], null]);
    coach.onFacts({ ...NOTHING, stance: true });
    expect([coach.hudMarks(), coach.stanceMark()]).toEqual([[], 'economy']);
  });

  it('names the places of the next click: a city until its item is chosen, a group (#1145)', () => {
    const { coach, map } = coachOf('defence');
    const at = (name: string): number => nodeNamed(map, name) ?? -1;
    coach.onMessage(msg('defence', '4', true, [0]));
    expect(coach.places()).toEqual({
      menus: [at('Flatford')],
      groups: [],
      nodes: [at('Flatford')],
    });
    coach.onFacts({ ...NOTHING, menu: at('Flatford') });
    expect(coach.places().menus).toEqual([at('Flatford')]);
    // The road is picked next: a click on the city is no click on its menu any more.
    coach.onFacts({ ...NOTHING, fort: at('Flatford') });
    expect(coach.places()).toEqual({ menus: [], groups: [], nodes: [] });
    coach.onMessage(msg('defence', '5', true, [0]));
    expect(coach.places()).toEqual({ menus: [], groups: [at('Millbrook')], nodes: [] });
  });

  it('keeps both groups clickable while the other one is picked (A1.2, #1145)', () => {
    const { coach, map } = coachOf('group-orders', { g: 'Fernhold' });
    const at = (name: string): number => nodeNamed(map, name) ?? -1;
    coach.onMessage(msg('group-orders', '1', true, [0]));
    coach.onSelection({ node: at('Fernhold') });
    expect(coach.current.card?.id).toBe('2');
    expect(coach.places()).toEqual({
      menus: [],
      groups: [at('Fernhold'), at('Lowfield')],
      nodes: [at('Ashwood')],
    });
  });

  it('marks the group first where the action line asks for it (A3.4, #1145)', () => {
    const { coach, map } = coachOf('supply-distribution');
    coach.onMessage(msg('supply-distribution', '4', true, [0]));
    expect(coach.places().groups).toEqual([nodeNamed(map, 'Fernhold')]);
    coach.onFacts({ ...NOTHING, group: nodeNamed(map, 'Fernhold') ?? -1 });
    expect(coach.places()).toEqual({ menus: [], groups: [], nodes: [nodeNamed(map, 'Ashwood')] });
  });

  it('keeps a text beside the running game until its own end (#1092)', () => {
    const { coach } = coachOf('economy');
    coach.onMessage(msg('economy', '2', false, []));
    expect(coach.current.card?.id).toBe('2');
    expect(coach.current.card?.canContinue).toBe(false);
    coach.onMessage(msg('economy', '2', false, [], false, 0, null, false, true));
    expect(coach.current.card).toBeNull();
    // III.4 answers an accepted order and still shows: the unit takes its time.
    const { coach: building } = coachOf('building');
    building.onMessage(msg('building', '4', false, []));
    expect(building.current.card?.id).toBe('4');
  });

  it('lets the picture of a stop run on as far as its chapter says', () => {
    const { coach } = coachOf('attack');
    const still = (beat: string): number | null => coach.stillOf(msg('attack', beat, true));
    expect(still('2')).toBeNull(); // the lines stand: whatever moves comes to its end
    for (const beat of ['3', '4', '9']) expect(still(beat)).toBeGreaterThan(0); // a shot in the air
  });

  it('walks a failure beat: Try again, the plan unlocked, only the plan allowed', () => {
    const { coach, map } = coachOf(withFailure(), { g: 'Fernhold' });
    coach.onMessage(msg('attack', '4', true, []));
    expect(coach.shows('planned')).toBe(false);
    coach.onMessage(msg('attack', 'F', true, [0]));
    expect(coach.current.card?.fail).toBe(true);
    expect(coach.current.card?.step).toBe(0);
    expect(coach.current.card?.canContinue).toBe(true);
    expect(coach.shows('planned')).toBe(true);
    const ashwood = nodeNamed(map, 'Ashwood') ?? -1;
    expect(
      coach.allows({ type: 'move', group: 'g', dest: ashwood, planned: false, bonus: 0 }),
    ).toBe(false);
    expect(coach.allows({ type: 'move', group: 'g', dest: ashwood, planned: true, bonus: 3 })).toBe(
      true,
    );
    // The next beat after it: the plan stays shown.
    coach.onMessage(msg('attack', '8', false, []));
    expect(coach.shows('planned')).toBe(true);
  });

  it('walks chapter IV: the fight in stops, the plan, and the clock to the end', () => {
    const { coach, resumed } = coachOf('attack', { g: 'Fernhold' });
    coach.onMessage(msg('attack', '1', true, [0]));
    expect(coach.current.card?.canContinue).toBe(false);
    expect(coach.current.card?.steps).toBe(11);
    coach.onMessage(msg('attack', '1', false, [1]));
    expect(coach.current.card).toBeNull(); // the army walks
    for (const [n, beat] of ['2', '3', '4', '5'].entries()) {
      coach.onMessage(msg('attack', beat, true, []));
      expect(coach.current.card?.id).toBe(beat);
      expect(coach.current.card?.canContinue).toBe(true);
      expect(coach.current.card?.marks).toEqual([]);
      coach.continue();
      expect(resumed()).toBe(n + 1);
    }
    expect(coach.shows('planned')).toBe(false);
    // The refill: a text beside the running game, no click goes on.
    coach.onMessage(msg('attack', '6', false, []));
    expect(coach.current.card?.id).toBe('6');
    expect(coach.current.card?.canContinue).toBe(false);
    coach.onMessage(msg('attack', '7', true, [0]));
    expect(coach.current.card?.id).toBe('7');
    expect(coach.shows('planned')).toBe(true);
    // The plan accepted, not begun yet: nothing; then IV.8 until the group sets off.
    coach.onMessage(msg('attack', '7', false, [1]));
    expect(coach.current.card).toBeNull();
    coach.onMessage(msg('attack', '8', false, []));
    expect(coach.current.card?.id).toBe('8');
    coach.onMessage(msg('attack', '8', false, [], false, 0, null, false, true));
    expect(coach.current.card).toBeNull();
    expect(coach.current.clockEnd).toBeNull();
    coach.onMessage(msg('attack', '10', true, [], false, 0, 600));
    expect(coach.shows('clock')).toBe(true);
    expect(coach.current.clockEnd).toBe(600);
    // Gone on: nothing shows until the group is full.
    coach.onMessage(msg('attack', '10', false, [], false, 0, 600));
    expect(coach.current.card).toBeNull();
    coach.onMessage(msg('attack', '11', true, [0], false, 0, 600));
    expect(coach.current.card?.id).toBe('11');
    expect(coach.shows('clock')).toBe(true);
    // The clock ran out: the chapter ends as won by VP.
    coach.onMessage(msg('attack', '11', false, [1], true, 0, 600, true));
    expect(coach.current.byClock).toBe(true);
  });

  it('allows the stance at every beat after chapter III, never ending a pause (review 5)', () => {
    const war = { type: 'set_stance', stance: 'war' } as const;
    for (const id of ['attack', 'defence', 'group-orders', 'supply-distribution'] as const) {
      const { coach } = coachOf(id);
      coach.onMessage(msg(id, '1', true, [0]));
      expect(coach.allows(war)).toBe(true);
      expect(coach.allowsFacts({ command: 'set_stance' })).toBe(true);
    }
    const { coach } = coachOf('building');
    coach.onMessage(msg('building', '1', true, [0]));
    expect(coach.allows(war)).toBe(false);
  });

  it('keeps the last card of a goal with Continue before the Seal (A1.5)', () => {
    const { coach, resumed } = coachOf('group-orders');
    coach.onMessage(msg('group-orders', '1', true, [0]));
    coach.onSelection({ node: null });
    expect(coach.current.card?.id).toBe('2');
    coach.onMessage(msg('group-orders', '3', false, []));
    coach.onMessage(msg('group-orders', '5', false, [], true));
    expect(coach.current.card?.canContinue).toBe(true);
    coach.finish();
    expect(coach.sealed).toBe(false);
    coach.continue();
    expect(resumed()).toBe(0);
    expect(coach.sealed).toBe(true);
  });

  it('shows the last card of a goal at the end though the map never drew its tick (#1075)', () => {
    const { coach } = coachOf('group-orders');
    coach.onMessage(msg('group-orders', '3', false, [1], false, 1));
    coach.onRender(244);
    // A1.5 begins at 246, the match ends at 247: the map stops two ticks behind, at 245.
    coach.onMessage(msg('group-orders', '5', false, [1], true, 246));
    coach.onRender(245);
    expect(coach.current.card).toBeNull();
    coach.finish();
    expect(coach.current.card?.id).toBe('5');
    expect(coach.current.card?.canContinue).toBe(true);
    expect(coach.sealed).toBe(false);
    coach.continue();
    expect(coach.sealed).toBe(true);
  });

  it('shows a beat only once the map has drawn its tick (review 4, P1)', () => {
    const { coach } = coachOf('units', { g: 'Highhold' });
    coach.onMessage(msg('units', '1', false, [1], false, 0));
    expect(coach.current.card).toBeNull();
    // I.3 begins at 77; the map is still at 75: nothing shows, the pause is the server's already.
    coach.onRender(75);
    coach.onMessage(msg('units', '3', true, [], false, 77));
    expect(coach.current.card).toBeNull();
    expect(coach.current.paused).toBe(true);
    coach.onRender(76);
    expect(coach.current.card).toBeNull();
    coach.onRender(77);
    expect(coach.current.card?.id).toBe('3');
    expect(coach.current.card?.canContinue).toBe(true);
  });

  it('shows a beat anyway when the map draws nothing for a while', () => {
    vi.useFakeTimers();
    try {
      const { coach } = coachOf('units', { g: 'Highhold' });
      coach.onMessage(msg('units', '3', true, [], false, 77));
      expect(coach.current.card).toBeNull();
      vi.advanceTimersByTime(BEAT_FALLBACK_MS - 1);
      expect(coach.current.card).toBeNull();
      vi.advanceTimersByTime(1);
      expect(coach.current.card?.id).toBe('3');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps only the city menu the card points into (review 6, pass 2)', () => {
    const { coach, map } = coachOf('building');
    const fernhill = nodeNamed(map, 'Fernhill') ?? -1;
    const millbrook = nodeNamed(map, 'Millbrook') ?? -1;
    // III.3 asks to recruit in Fernhill: its open menu stays.
    coach.onMessage(msg('building', '3', true, [0]));
    expect(coach.keepsMenu(fernhill)).toBe(true);
    // III.5 asks to open Millbrook's menu: Fernhill's closes, Millbrook's would stay.
    coach.onMessage(msg('building', '5', true, [0]));
    expect(coach.keepsMenu(fernhill)).toBe(false);
    expect(coach.keepsMenu(millbrook)).toBe(true);
    // No card on screen (the order given): nothing is closed.
    coach.onMessage(msg('building', '5', false, [1]));
    expect(coach.current.card).toBeNull();
    expect(coach.keepsMenu(fernhill)).toBe(true);
  });

  it('shows no card for a beat that answers the order while the army walks (A1.3)', () => {
    const { coach } = coachOf('group-orders', { g: 'Fernhold' });
    coach.onMessage(msg('group-orders', '3', false, []));
    expect(coach.current.card).toBeNull();
    expect(coach.hudMarks()).toEqual([]);
    // The next beat shows again.
    coach.onMessage(msg('group-orders', '5', false, []));
    expect(coach.current.card).not.toBeNull();
  });

  it('keeps a failure card after Continue until the plan is given', () => {
    const { coach } = coachOf(withFailure(), { g: 'Fernhold' });
    coach.onMessage(msg('attack', 'F', true, [0]));
    coach.onMessage(msg('attack', 'F', false, [0]));
    expect(coach.current.card?.id).toBe('F');
    expect(coach.current.card?.canContinue).toBe(false);
    coach.onMessage(msg('attack', 'F', false, [1]));
    expect(coach.current.card).toBeNull();
  });

  it('walks a focus phase: no card, its marks, no step lozenge (review 4, P5)', () => {
    // No chapter has one since #1092; the client keeps the mechanism.
    const economy = chapterOf('economy');
    const [first, ...rest] = economy.beats;
    const focus = {
      id: '1W',
      on: { continued: '1' },
      focus: 30,
      mark: [{ hud: 'cp' }],
    } as unknown as Chapter['beats'][number];
    const { coach } = coachOf({ ...economy, beats: [first, focus, ...rest] });
    coach.onMessage(msg('economy', '1', true, []));
    expect(coach.current.card?.steps).toBe(6);
    expect(coach.current.focus).toBeNull();
    const seq = coach.current.seq;
    coach.onMessage(msg('economy', '1W', false, []));
    expect(coach.current.card).toBeNull();
    expect(coach.current.focus).toEqual([{ hud: 'cp' }]);
    expect(coach.hudMarks()).toEqual(['cp']);
    expect(coach.current.seq).toBeGreaterThan(seq);
    coach.onMessage(msg('economy', '2', false, [], false, 35));
    expect(coach.current.focus).toBeNull();
    coach.onRender(35);
    expect(coach.current.card?.id).toBe('2');
    expect(coach.current.card?.step).toBe(2);
    expect(coach.shows('supply')).toBe(true);
  });

  it('counts the standing orders, a cancel taking one back', () => {
    const allow = chapterOf('units').beats[3]?.allow ?? []; // I.4
    expect(standingOrders(allow, [0, 0])).toBe(0);
    expect(standingOrders(allow, [1, 0])).toBe(1);
    expect(standingOrders(allow, [1, 1])).toBe(0);
    expect(standingOrders(allow, [2, 1])).toBe(1);
  });

  it('shows no card before the first beat and allows nothing', () => {
    const { coach } = coachOf('defence');
    coach.onMessage(msg('defence', null, false, []));
    expect(coach.current.card).toBeNull();
    expect(coach.current.allow).toEqual([]);
    expect(coach.shows('vp')).toBe(true);
    expect(coach.shows('fort')).toBe(false);
  });
});

describe('progress (section 7.8) and Charter (section 3)', () => {
  it('reads the server progress and writes only the flags', () => {
    const wire = {
      done: ['units', 'nope', 'units'],
      offer_off: true,
      first_match: false,
      first_match_id: '7',
      hints: ['H3', 'H5', 'H1'],
      hints_off: true,
    } as unknown as Parameters<typeof fromWire>[0];
    const progress = fromWire(wire);
    expect(progress).toEqual({
      v: 1,
      done: ['units'],
      offerOff: true,
      firstMatch: false,
      firstMatchId: '7',
      hints: ['H1', 'H3'],
      hintsOff: true,
    });
    expect(toFlags(progress)).toEqual({
      offer_off: true,
      first_match: false,
      first_match_id: '7',
      hints: ['H1', 'H3'],
      hints_off: true,
    });
  });

  it('offers the tutorial until a chapter is done, the first match played or the box ticked', () => {
    expect(offerAllowed(EMPTY_PROGRESS)).toBe(true);
    expect(offerAllowed({ ...EMPTY_PROGRESS, done: ['units'] })).toBe(false);
    expect(offerAllowed({ ...EMPTY_PROGRESS, firstMatch: true })).toBe(false);
    expect(offerAllowed({ ...EMPTY_PROGRESS, offerOff: true })).toBe(false);
  });

  it('opens the seals one by one, the first match and Advanced after V (section 1, round 7)', () => {
    expect(sealStates(EMPTY_PROGRESS)).toEqual({
      units: 'next',
      economy: 'locked',
      building: 'locked',
      attack: 'locked',
      defence: 'locked',
      match: 'locked',
      'group-orders': 'locked',
      'supply-distribution': 'locked',
    });
    expect(defaultSeat(EMPTY_PROGRESS)).toBe('units');
    const progress: TutorialProgress = {
      ...EMPTY_PROGRESS,
      done: ['units', 'economy', 'building'],
    };
    expect(sealStates(progress)).toMatchObject({
      building: 'done',
      attack: 'next',
      defence: 'locked',
      match: 'locked',
    });
    const main: TutorialProgress = { ...EMPTY_PROGRESS, done: MAIN_CHAPTERS };
    expect(sealStates(main)).toMatchObject({
      defence: 'done',
      match: 'next',
      'group-orders': 'open',
      'supply-distribution': 'open',
    });
    expect(defaultSeat(main)).toBe('match');
    const finished: TutorialProgress = {
      ...EMPTY_PROGRESS,
      done: [...MAIN_CHAPTERS, 'group-orders'],
      firstMatch: true,
    };
    expect(sealStates(finished)).toMatchObject({
      match: 'done',
      'group-orders': 'done',
      'supply-distribution': 'next',
    });
    expect(defaultSeat(finished)).toBe('supply-distribution');
    const all: TutorialProgress = {
      ...EMPTY_PROGRESS,
      done: [...MAIN_CHAPTERS, ...ADVANCED_CHAPTERS],
      firstMatch: true,
    };
    expect(new Set(Object.values(sealStates(all)))).toEqual(new Set(['done']));
    expect(defaultSeat(all)).toBe('match');
  });

  it('keeps a first match open that was played before chapter V', () => {
    const early: TutorialProgress = { ...EMPTY_PROGRESS, done: ['units'], firstMatch: true };
    expect(sealStates(early)).toMatchObject({
      economy: 'next',
      match: 'done',
      'group-orders': 'locked',
    });
    expect(defaultSeat(early)).toBe('economy');
  });

  it('leads from a result to the next chapter, after V to the first match, else to all', () => {
    const on = (chapter: ChapterId) => wayOn(chapter, EMPTY_PROGRESS);
    expect(MAIN_CHAPTERS.slice(0, 4).map(on)).toEqual(['economy', 'building', 'attack', 'defence']);
    expect(on('defence')).toBe('match');
    expect(on('group-orders')).toBe('supply-distribution');
    expect(on('supply-distribution')).toBeNull();
    // A replayed chapter leads on in the same way; a first match already played is not offered.
    expect(wayOn('units', { ...EMPTY_PROGRESS, done: MAIN_CHAPTERS })).toBe('economy');
    expect(wayOn('defence', { ...EMPTY_PROGRESS, firstMatch: true })).toBeNull();
  });
});
