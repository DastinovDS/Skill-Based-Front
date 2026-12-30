import { describe, expect, it } from 'vitest';
import {
  isPhone,
  needsPhoneNotice,
  passPhoneNotice,
  PHONE_PASSED_KEY,
  TOUCH_ONLY,
  type Device,
} from './phoneNotice.ts';

// The owner's rule (2026-12-30): a small touch screen without a mouse, and no other device.
function device(width: number, height: number, touchOnly: boolean): Device {
  return {
    screen: { width, height },
    matchMedia: (query) => ({ matches: query === TOUCH_ONLY && touchOnly }),
  };
}

function storage(start: Record<string, string> = {}) {
  const data = new Map(Object.entries(start));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const broken = (): never => {
  throw new Error('blocked');
};

describe('who the phone notice is for', () => {
  it.each([
    ['a phone upright', 390, 844, true, true],
    ['a phone sideways', 844, 390, true, true],
    ['a large phone', 440, 956, true, true],
    ['a narrow window of a computer', 1920, 1080, false, false],
    ['a small screen with a mouse', 390, 844, false, false],
    ['a laptop with a touch screen', 1366, 768, false, false],
    ['a tablet with a mouse', 1024, 768, false, false],
    ['a tablet without a mouse', 744, 1133, true, false],
  ])('%s', (_, width, height, touchOnly, phone) => {
    expect(isPhone(device(width, height, touchOnly))).toBe(phone);
  });

  it('does not come back once passed', () => {
    const phone = device(390, 844, true);
    const kept = storage();
    expect(needsPhoneNotice(phone, () => kept)).toBe(true);
    passPhoneNotice(() => kept);
    expect(needsPhoneNotice(phone, () => kept)).toBe(false);
    expect([...kept.data.keys()]).toEqual([PHONE_PASSED_KEY]);
  });

  it('stands when the storage cannot be read, and can still be passed', () => {
    expect(needsPhoneNotice(device(390, 844, true), broken)).toBe(true);
    expect(() => {
      passPhoneNotice(broken);
    }).not.toThrow();
  });
});
