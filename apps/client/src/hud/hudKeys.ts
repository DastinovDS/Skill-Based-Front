/**
 * The keys of the HUD itself (ui-style 10 and 11): `?` help, `H` (or `Home`) fit the map, `M` sound
 * on or off, `F8` mark a problem (#810), the double `Esc` that opens the exit dialog, and `Esc`
 * that closes an overlay. The keys of the orders (`match/keyEvents.ts`) come after these. `H`, `M`
 * and `F8` are the defaults of their bindings (#966); `?`, `F1`, `Home` and `Esc` are fixed.
 */
import type { KeyMap } from '../app/keyBindings.ts';
import { keyBindings } from '../app/keyBindingsState.svelte.ts';
import { DOUBLE_ESC_MS, type HudChrome } from './chrome.svelte.ts';

/** The parts of a keyboard event the HUD needs. */
export interface HudKeyInput {
  readonly type: 'keydown' | 'keyup';
  readonly code: string;
  readonly key: string;
  readonly repeat?: boolean;
}

/**
 * `handled`: the HUD took the key (prevent the default); `blocked`: an overlay is open, the game
 * keys must not act but the browser keeps its default (Tab, Enter on a button); `pass`: not ours.
 */
export type HudKeyResult = 'handled' | 'blocked' | 'pass';

export interface HudKeyActions {
  /** "Fit map". */
  fit: () => void;
  /** Sound on or off (`M`, #71). Absent: the key is not the HUD's. */
  mute?: () => void;
  /** "Mark a problem" (`F8`, #810): the last minute of diagnostics to the server log. */
  mark?: () => void;
  /**
   * Nothing is selected and no order menu is open: an `Esc` now has nothing to drop, so two of
   * them in a row ask to leave the match. Absent: always idle (the unit tests of the keys).
   */
  idle?: () => boolean;
}

export function hudKey(
  chrome: HudChrome,
  input: HudKeyInput,
  actions: HudKeyActions,
  now: number,
  keys: KeyMap = keyBindings.keys,
): HudKeyResult {
  if (input.type !== 'keydown') return chrome.modal ? 'blocked' : 'pass';
  if (input.code === 'Escape') {
    // A held Esc is one press (#1165): its repeats neither count as the second one nor close what it
    // opened.
    if (input.repeat === true) return chrome.modal ? 'handled' : 'pass';
    if (chrome.modal) {
      chrome.closeAll();
      return 'handled';
    }
    // An Esc that drops a selection or closes a menu is the map's (it never counts); only an Esc
    // with nothing to drop counts for the double press: two of them ask whether to leave.
    if (actions.idle?.() === false) {
      chrome.lastEscape = -Infinity;
      return 'pass';
    }
    const double = now - chrome.lastEscape <= DOUBLE_ESC_MS;
    chrome.lastEscape = double ? -Infinity : now;
    if (double) {
      chrome.openExit();
      return 'handled';
    }
    return 'pass';
  }
  if (chrome.exitOpen) return 'blocked';
  if (input.key === '?' || input.code === 'F1') {
    if (input.repeat !== true) chrome.settingsOpen = !chrome.settingsOpen;
    return 'handled';
  }
  if (input.code === keys.mute && actions.mute !== undefined) {
    if (input.repeat !== true) actions.mute();
    return 'handled';
  }
  // A mark works with an overlay open too: the problem may be in it.
  if (input.code === keys.mark && actions.mark !== undefined) {
    if (input.repeat !== true) actions.mark();
    return 'handled';
  }
  if (chrome.modal) return 'blocked';
  if (input.code === 'Home' || input.code === keys.fit) {
    if (input.repeat !== true) actions.fit();
    return 'handled';
  }
  return 'pass';
}

const TEXT_INPUTS = new Set(['INPUT', 'SELECT', 'TEXTAREA']);

/**
 * A keyboard event of the page through the HUD keys: `true` means the HUD took it (or an overlay
 * is open) and the order keys must not see it. `preventDefault` is called here when the key was
 * the HUD's own. Typing in a field and shortcuts with Ctrl, Meta or Alt are left alone.
 */
export function routeKey(
  chrome: HudChrome,
  event: KeyboardEvent,
  actions: HudKeyActions,
  now: number = performance.now(),
): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const target = event.target;
  const typing =
    target instanceof HTMLElement &&
    TEXT_INPUTS.has(target.tagName) &&
    !(target instanceof HTMLInputElement && target.type === 'checkbox');
  if (typing && event.code !== 'Escape') return false;
  const result = hudKey(
    chrome,
    {
      type: event.type === 'keyup' ? 'keyup' : 'keydown',
      code: event.code,
      key: event.key,
      repeat: event.repeat,
    },
    actions,
    now,
  );
  if (result === 'handled') event.preventDefault();
  return result !== 'pass';
}
