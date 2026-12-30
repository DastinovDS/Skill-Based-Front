import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale, setLocale } from '../i18n/index.ts';
import { DEFAULT_MAP } from '../map/bundledMaps.ts';
import { OrderBook } from '../match/orderBook.ts';
import { OrderController } from '../match/orderController.ts';
import type { Command } from '../protocol.gen.ts';
import type { Insets } from '../render/camera.ts';
import { HudChrome } from './chrome.svelte.ts';
import { DEV_PLAYER, DEV_RULES, devSnapshot } from './devFeed.ts';
import Hud from './Hud.svelte';
import { HudState } from './hudState.svelte.ts';
import type { UiFlag } from '../protocol.gen.ts';
import { FULL_GATE, UI_FLAGS } from '../tutorial/gate.ts';

describe('Hud', () => {
  const initial = getLocale();
  let mounted: Record<string, unknown> | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    if (mounted !== undefined) {
      void unmount(mounted);
      mounted = undefined;
    }
    vi.useRealTimers();
    setLocale(initial);
    document.body.innerHTML = '';
  });

  function render(
    options: {
      oninsets?: (insets: Insets) => void;
      dev?: boolean;
      rendererFailed?: boolean;
      onreload?: () => void;
      onpause?: () => void;
      gate?: ReadonlySet<UiFlag>;
      chapter?: string;
    } = {},
  ) {
    const state = new HudState({
      me: DEV_PLAYER,
      nicks: ['Ember', 'Guest'],
      rules: DEV_RULES,
      map: DEFAULT_MAP,
    });
    const book = new OrderBook();
    const sent: Command[] = [];
    const orders = new OrderController({
      hud: state,
      map: DEFAULT_MAP,
      rules: DEV_RULES,
      book,
      send: (cmd) => sent.push(cmd),
    });
    const chrome = new HudChrome();
    const target = document.body.appendChild(document.createElement('div'));
    mounted = mount(Hud, {
      target,
      props: {
        rendererFailed: options.rendererFailed ?? false,
        onreload: options.onreload,
        onpause: options.onpause,
        hud: state,
        orders,
        chrome,
        oninsets: options.oninsets,
        ...(options.gate === undefined ? {} : { gate: options.gate }),
        ...(options.chapter === undefined ? {} : { chapter: options.chapter }),
        dev:
          options.dev === true
            ? {
                maps: ['artery'],
                mapName: 'artery',
                scenes: ['demo'],
                sceneId: 'demo',
                fps: 60,
                onselectmap: () => undefined,
                onselectscene: () => undefined,
              }
            : undefined,
      },
    });
    flushSync(); // the effects (the subscription to the answers of commands) have run
    return { target, state, orders, book, sent, chrome };
  }

  const button = (target: HTMLElement, label: string) =>
    [...target.querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') ?? b.textContent).includes(label),
    );

  it('tells that the map stopped drawing and offers Reload (#418)', () => {
    setLocale('en');
    const onreload = vi.fn();
    const { target } = render({ rendererFailed: true, onreload });
    expect(target.querySelector('.renderer [role="alert"]')?.textContent).toContain(
      'could not be drawn',
    );
    button(target, 'Reload')?.click();
    expect(onreload).toHaveBeenCalledOnce();
  });

  it('shows the pause button only when a pause is offered (#448)', () => {
    setLocale('en');
    const onpause = vi.fn();
    const offered = render({ onpause });
    const live = button(offered.target, 'Pause');
    expect(live?.disabled).toBe(false);
    live?.click();
    expect(onpause).toHaveBeenCalledOnce();
    void unmount(mounted as Record<string, unknown>);
    mounted = undefined;
    document.body.innerHTML = '';

    // A rated match, or a pause already used: nothing to click.
    const none = render();
    expect(button(none.target, 'Pause')).toBeUndefined();
  });

  // The tutorial gate (#806, docs/design/tutorial.md 4.9): each flag hides its pieces of the top
  // bar; "everything" (a normal match) is the same HUD as without a gate.
  it('hides the top-bar pieces of a tutorial beat, each by its flag', () => {
    setLocale('en');
    const pieces = (gate: ReadonlySet<UiFlag> | undefined): string[] => {
      const { target, state } = render(gate === undefined ? {} : { gate });
      state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 250));
      flushSync();
      const found = [...target.querySelectorAll('[data-coach]')].map(
        (el) => el.getAttribute('data-coach') ?? '',
      );
      void unmount(mounted as Record<string, unknown>);
      mounted = undefined;
      document.body.innerHTML = '';
      return found.sort();
    };
    const all = ['alerts', 'clock', 'cp', 'factories', 'stance', 'vp'];
    expect(pieces(undefined)).toEqual(all);
    expect(pieces(FULL_GATE)).toEqual(all);
    expect(pieces(new Set())).toEqual([]);
    const flagOf: Record<string, UiFlag> = {
      cp: 'cp',
      factories: 'factories',
      stance: 'stance',
      vp: 'vp',
      clock: 'clock',
      alerts: 'alerts',
    };
    for (const piece of all) {
      const flag = flagOf[piece] as UiFlag;
      const gate = new Set(UI_FLAGS.filter((f) => f !== flag));
      expect(pieces(gate), piece).toEqual(all.filter((p) => p !== piece));
    }
  });

  it('hides the notices in a chapter until they are unlocked, and words the exit for a chapter', () => {
    setLocale('en');
    const { target, state, chrome } = render({
      gate: new Set<UiFlag>(),
      chapter: 'I · Units and movement',
    });
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 250));
    state.toasts.push({ tone: 'neutral', icon: 'info', text: 'a notice' });
    flushSync();
    expect(target.textContent).not.toContain('a notice');
    chrome.openExit();
    flushSync();
    const dialog = target.querySelector('[role="alertdialog"]');
    expect(dialog?.textContent).toContain('Leave the chapter?');
    expect(dialog?.textContent).toContain('I · Units and movement');
    expect(dialog?.textContent).toContain('the chapter will start over.');
    expect(button(target, 'Leave the chapter')).toBeDefined();
    expect(button(target, 'Forfeit')).toBeUndefined();
  });

  it('has no side panel and shows the numbers of the snapshot in the top bar', () => {
    setLocale('en');
    const { target, state } = render();
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 250));
    flushSync();
    expect(target.querySelector('aside')).toBeNull();
    const bar = (target.querySelector('header')?.textContent ?? '').replace(/\s+/g, ' ');
    // Tick 250 at 10 Hz of a 9000-tick match (DEC-22): 875 s = 14:35 left; 2.5 CP (1 CP per
    // 100 ticks in Balance).
    expect(bar).toContain('14:35');
    // No words where a sign says it (ui-style 53): the stance and the nicks are accessible names.
    expect(bar).not.toContain('Ember');
    expect(target.querySelector('[aria-label^="Stance: Balance"]')).not.toBeNull();
    expect(target.querySelector('[aria-label^="VP score"]')?.getAttribute('aria-label')).toBe(
      // #930, P1: the next credit from the ruleset period (300 ticks: 50 ticks, 5 s, from 250) and
      // the gains of both sides (`View.vp_gain`).
      'VP score: Ember 2, Guest 1. Next credit in 5 s: Ember +3, Guest +2',
    );
    // CP as one Double frame gauge: the numeral and a ruled scale.
    expect(target.querySelectorAll('.cp .gauge')).toHaveLength(1);
    expect(target.querySelector('.cp .num')?.textContent.trim()).toBe('2.5');
  });

  it('keeps the last CP and score, dimmed and not clickable, between a reset and the next snapshot (#1069)', () => {
    setLocale('en');
    const { target, state } = render();
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 250));
    flushSync();
    const bar = target.querySelector('header') as HTMLElement;
    expect(bar.classList.contains('stale')).toBe(false);
    state.reset();
    flushSync();
    // The numbers stay, the bar is dimmed, the stance chip takes no click.
    expect(bar.classList.contains('stale')).toBe(true);
    expect(target.querySelector('.cp .num')?.textContent.trim()).toBe('2.5');
    expect(target.querySelector('[aria-label^="VP score"]')).not.toBeNull();
    expect(target.querySelector('.chip')?.getAttribute('aria-disabled')).toBe('true');
    // The next snapshot brings the bar back.
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 260));
    flushSync();
    expect(bar.classList.contains('stale')).toBe(false);
    expect(target.querySelector('.chip')?.getAttribute('aria-disabled')).toBe('false');
  });

  it('tells what the gilt lozenge of the VP rail is (#1069)', () => {
    setLocale('en');
    const { target, state } = render();
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 250));
    flushSync();
    expect(target.querySelector('.rail-loz')?.getAttribute('title')).toContain('Next VP credit');
  });

  it('shows the CP as the Double frame: the bar while it grows, the frame drawn in at the cap (#860)', () => {
    setLocale('en');
    const { target, state } = render();
    // Tick 30 at 1 CP per 100 ticks (Balance): 0.3 CP of 5, growing.
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 30));
    flushSync();
    const cp = (): Element | null => target.querySelector('.cp');
    expect(cp()?.getAttribute('aria-label')).toBe('CP: 0.3 of 5');
    expect(cp()?.querySelector('.gauge.full')).toBeNull();
    expect(Number(cp()?.querySelector('.bar')?.getAttribute('width'))).toBeGreaterThan(0);
    // Tick 500 is at the cap: the frame is drawn in (a shape, not a colour; AGENTS.md 7.4).
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, 500));
    flushSync();
    expect(cp()?.getAttribute('aria-label')).toBe('CP: 5 of 5, at the cap');
    expect(cp()?.querySelector('.gauge.full')).not.toBeNull();
    expect(cp()?.querySelectorAll('.frame path').length).toBeGreaterThan(0);
  });

  it('has no selection card: a selection is a data attribute, there is no hint line', () => {
    setLocale('en');
    const { target, state, orders } = render();
    const snapshot = devSnapshot(DEFAULT_MAP, DEV_RULES, 30);
    state.onSnapshot(snapshot);
    flushSync();
    const hud = target.querySelector('.hud');
    expect(hud?.getAttribute('data-selection')).toBe('none');
    expect(target.querySelector('.selection')).toBeNull();
    expect(target.querySelector('[aria-label="Orders"]')).toBeNull();
    const group = snapshot.view.groups[0];
    if (group === undefined) throw new Error('no group');
    orders.click({ kind: 'group', id: group.id }, false);
    flushSync();
    expect(hud?.getAttribute('data-selection')).toBe(`group:${group.id}`);
    expect(target.querySelector('.selection')).toBeNull();
    expect(target.querySelector('[aria-label="Orders"]')).toBeNull(); // no hint line at the bottom
    orders.deselect();
    flushSync();
    expect(hud?.getAttribute('data-selection')).toBe('none');
  });

  it('has neither the in-match menu nor the event journal nor a language switcher', () => {
    setLocale('en');
    const { target } = render();
    expect(target.querySelector('select')).toBeNull();
    expect(button(target, 'Menu')).toBeUndefined();
    expect(button(target, 'Event journal')).toBeUndefined();
    expect(target.querySelector('aside')).toBeNull();
  });

  it('puts the map and scene pickers and the frame rate in the dev panel of the dev screen only', () => {
    setLocale('en');
    expect(render().target.textContent).not.toContain('artery');
    document.body.innerHTML = '';
    const { target } = render({ dev: true });
    expect(target.textContent).toContain('artery');
    expect(target.textContent).toContain('FPS: 60');
  });

  it('reports the height of the top bar as the inset for "fit map"', () => {
    const reported: Insets[] = [];
    render({ oninsets: (insets) => reported.push(insets) });
    flushSync();
    expect(reported.length).toBeGreaterThan(0);
    expect(reported[0]).toMatchObject({ left: 0, right: 0, bottom: 0 });
  });

  it('offers the interface scale in the settings of a match and tells the camera at once (#1173)', () => {
    setLocale('en');
    vi.stubGlobal('innerWidth', 1920);
    vi.stubGlobal('innerHeight', 1080);
    const reported: Insets[] = [];
    const { target, chrome } = render({ oninsets: (insets) => reported.push(insets) });
    chrome.settingsOpen = true;
    flushSync();
    const radio = (name: string): HTMLElement | undefined =>
      [...target.querySelectorAll<HTMLElement>('[role="radio"]')].find(
        (el) => el.textContent.trim() === name,
      );
    try {
      radio('150%')?.click();
      flushSync();
      expect(reported.at(-1)?.scale).toBe(1.5);
      expect(document.documentElement.style.getPropertyValue('--match-scale')).toBe('1.5');
    } finally {
      radio('100%')?.click();
      flushSync();
      vi.unstubAllGlobals();
    }
    expect(reported.at(-1)?.scale).toBe(1);
  });

  it('forfeits only after the dialog is confirmed, and "Keep playing" has the focus', async () => {
    setLocale('en');
    const { target, sent, chrome } = render();
    button(target, 'Exit')?.click();
    flushSync();
    expect(chrome.exitOpen).toBe(true);
    expect(target.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(target.textContent).toContain('Leave the match?');
    await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement?.textContent).toContain('Keep playing');
    expect(sent).toEqual([]);
    button(target, 'Keep playing')?.click();
    flushSync();
    expect(target.querySelector('[role="alertdialog"]')).toBeNull();
    expect(sent).toEqual([]);
    button(target, 'Exit')?.click();
    flushSync();
    button(target, 'Forfeit and leave')?.click();
    flushSync();
    expect(sent).toEqual([{ type: 'forfeit' }]);
    expect(target.querySelector('[role="alertdialog"]')).toBeNull();
  });

  /** The own group of the dev snapshot ordered at an enemy node, refused with `code`. */
  function refuseMove(code: string): ReturnType<typeof render> {
    const view = render();
    const snapshot = devSnapshot(DEFAULT_MAP, DEV_RULES, 30);
    view.state.onSnapshot(snapshot);
    const group = snapshot.view.groups[0];
    const enemy = snapshot.view.nodes.find((n) => n.owner === 1 && n.detail === 'exact');
    if (group === undefined || enemy === undefined) throw new Error('small dev snapshot');
    view.orders.click({ kind: 'group', id: group.id }, false);
    view.orders.click({ kind: 'node', id: enemy.id }, false);
    view.book.onAck({
      type: 'ack',
      seq: 1,
      applied_tick: 31,
      path: null,
      arrive_tick: null,
      reject_code: code,
      kind: null,
      cost: null,
      members: null,
    });
    flushSync();
    return view;
  }

  it('shows no toast for a refused command, logs it and flashes the CP gauge for CP (#765)', () => {
    setLocale('en');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { target } = refuseMove('NOT_ENOUGH_CP');
    expect(target.querySelector('.toast')).toBeNull();
    expect(target.querySelector('.gauge.short')).not.toBeNull();
    expect(warn).toHaveBeenCalledWith('[client] command refused: move NOT_ENOUGH_CP');
    warn.mockRestore();
  });

  it('tells a refusal code this client does not know, the reason alone (#765, B1, B5)', () => {
    setLocale('en');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { target } = refuseMove('SOMETHING_NEW');
    const toast = target.querySelector('.toast.warn')?.textContent ?? '';
    expect(toast).toContain('The server refused the command');
    expect(toast).not.toContain('Rejected');
    expect(warn).toHaveBeenCalledWith('[client] command refused: move SOMETHING_NEW');
    warn.mockRestore();
  });

  it('tells the groups a group order went without, with their reason (DEC-48, B3)', () => {
    setLocale('en');
    const { target, orders } = render();
    const cmd: Command = {
      type: 'group_move',
      groups: ['a', 'b'],
      dest: 3,
      planned: false,
      bonus: 0,
    };
    orders.ui.emit({ kind: 'dropped', code: 'GROUP_BUSY', count: 1, cmd });
    flushSync();
    expect(target.querySelector('.toast.warn')?.textContent).toContain(
      '1 group stays. It is waiting to depart.',
    );
  });

  it('tells how many of a group the server split went with a group order (#913)', () => {
    setLocale('en');
    const { target, orders } = render();
    const cmd: Command = {
      type: 'group_move',
      groups: ['a', 'b'],
      dest: 3,
      planned: false,
      bonus: 0,
    };
    orders.ui.emit({ kind: 'split', units: 3, of: 5, cmd });
    flushSync();
    expect(target.querySelector('.toast.neutral')?.textContent).toContain(
      'Only 3 of 5 can go. The rest stay.',
    );
  });

  it('opens the settings of the match from the button and closes them with Done', () => {
    setLocale('en');
    const { target, chrome } = render();
    button(target, 'Settings')?.click();
    flushSync();
    expect(chrome.settingsOpen).toBe(true);
    const sheet = target.querySelector('[role="dialog"]')?.textContent ?? '';
    expect(sheet).toContain('fit the map');
    // Keys, sound, motion: no map legend and no way to the rules page in a match.
    expect(sheet).toContain('Sound');
    expect(sheet).not.toMatch(/On the map|How to play/);
    button(target, 'Done')?.click();
    flushSync();
    expect(target.querySelector('[role="dialog"]')).toBeNull();
  });

  it('has no key bar: the keys are in the help (owner 2026-11-10, #928)', () => {
    setLocale('en');
    const { target } = render();
    expect(target.querySelector('kbd')).toBeNull();
    expect(target.querySelector('[aria-label="Key hints"]')).toBeNull();
  });

  it('turns the timer amber in the last minute and adds one toast', () => {
    setLocale('en');
    const { target, state } = render();
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, DEV_RULES.match_ticks - 590));
    flushSync();
    expect(target.querySelector('.timer.last')).not.toBeNull();
    expect(target.textContent).toContain('0:59');
    state.onSnapshot(devSnapshot(DEFAULT_MAP, DEV_RULES, DEV_RULES.match_ticks - 580));
    state.onRender(Number.POSITIVE_INFINITY);
    flushSync();
    expect(target.querySelectorAll('.toast')).toHaveLength(1);
    expect(target.querySelector('.toast')?.textContent).toContain('One minute left!');
  });
});
