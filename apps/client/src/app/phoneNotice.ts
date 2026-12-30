/**
 * Who reads that the game is played on a computer before anything else (owner, 2026-12-30): a small
 * touch screen without a mouse. The map cannot be zoomed or moved by touch and the top bar does not
 * fit there. By what the device can do and the size of its screen, never by the user agent; the
 * screen, not the window, so a narrow window on a computer is none. A laptop with a touch screen
 * points with its trackpad (`fine`) and a tablet has a screen that is not small, so neither is one.
 * The notice is passed once per browser.
 */

/** A screen is small when its short side is under this, CSS px (phones are 320 to 480 wide). */
export const PHONE_SHORT_SIDE = 600;
/** The finger is the pointer and nothing hovers. */
export const TOUCH_ONLY = '(pointer: coarse) and (hover: none)';
export const PHONE_PASSED_KEY = 'gow.phone-notice';

export interface Device {
  matchMedia(query: string): { readonly matches: boolean };
  readonly screen: { readonly width: number; readonly height: number };
}

export function isPhone(device: Device): boolean {
  const { width, height } = device.screen;
  return device.matchMedia(TOUCH_ONLY).matches && Math.min(width, height) < PHONE_SHORT_SIDE;
}

/** Whether the notice stands before the game; storage that cannot be read counts as not passed. */
export function needsPhoneNotice(device: Device, storage: () => Pick<Storage, 'getItem'>): boolean {
  if (!isPhone(device)) return false;
  try {
    return storage().getItem(PHONE_PASSED_KEY) === null;
  } catch {
    return true;
  }
}

export function passPhoneNotice(storage: () => Pick<Storage, 'setItem'>): void {
  try {
    storage().setItem(PHONE_PASSED_KEY, '1');
  } catch {
    // No storage: the notice comes back with the next page, and this one goes on.
  }
}
