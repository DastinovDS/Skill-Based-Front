import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapSigns } from '../render/mapSigns.ts';
import { reducedMotion, setReducedMotion } from '../render/motion.ts';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  matchScale,
  motionOverride,
  saveSettings,
  scaleValue,
  SETTINGS_STORAGE_KEY,
} from './settings.ts';
import { SettingsState } from './settingsState.svelte.ts';

function memory(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  } as unknown as Storage;
}

const broken = (): Storage => {
  throw new Error('blocked');
};

afterEach(() => {
  setReducedMotion(null);
  vi.unstubAllGlobals();
});

describe('loadSettings and saveSettings', () => {
  it('starts from the defaults: 100 %, the system motion, the scene once a session', () => {
    expect(loadSettings(() => memory())).toEqual({
      scale: 100,
      motion: 'system',
      intro: 'session',
      cityNames: true,
      cityCapacity: false,
    });
  });

  it('reads back what it saved', () => {
    const store = memory();
    const chosen = {
      scale: 150,
      motion: 'reduced',
      intro: 'off',
      cityNames: false,
      cityCapacity: true,
    } as const;
    saveSettings(() => store, chosen);
    expect(loadSettings(() => store)).toEqual(chosen);
  });

  it('takes the default for a damaged or unknown value, field by field', () => {
    const store = memory({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({
        scale: 175,
        motion: 'full',
        intro: 7,
        cityNames: 'no',
      }),
    });
    expect(loadSettings(() => store)).toEqual({ ...DEFAULT_SETTINGS, motion: 'full' });
    expect(loadSettings(() => memory({ [SETTINGS_STORAGE_KEY]: '{not json' }))).toEqual(
      DEFAULT_SETTINGS,
    );
    expect(loadSettings(() => memory({ [SETTINGS_STORAGE_KEY]: 'null' }))).toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it('works without a storage: the defaults, and saving does not throw', () => {
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(() => {
      saveSettings(broken, DEFAULT_SETTINGS);
    }).not.toThrow();
  });
});

describe('the values the page takes', () => {
  it('motion: system leaves the media query in charge, the others override it', () => {
    expect(motionOverride('system')).toBeNull();
    expect(motionOverride('full')).toBe(false);
    expect(motionOverride('reduced')).toBe(true);
  });

  it('scale: the root variable is a plain number', () => {
    expect(scaleValue(100)).toBe('1');
    expect(scaleValue(125)).toBe('1.25');
    expect(scaleValue(150)).toBe('1.5');
  });
});

// ui-style 67: the interface scale over the map.
describe('the scale of a match', () => {
  it('is the chosen one in a window from 1366 x 720 on', () => {
    for (const [w, h] of [
      [1366, 768],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      expect(matchScale(100, w, h)).toBe(1);
      expect(matchScale(125, w, h)).toBe(1.25);
      expect(matchScale(150, w, h)).toBe(1.5);
    }
  });

  it('is the largest that fits a smaller one, in steps of 5 %', () => {
    expect(matchScale(125, 1280, 720)).toBe(1.25);
    expect(matchScale(150, 1280, 720)).toBe(1.4);
    expect(matchScale(150, 960, 600)).toBe(1.05);
    // A low window: a wide bar has room, the cards have not.
    expect(matchScale(150, 1920, 600)).toBe(1.25);
  });

  it('never goes under 100 %', () => {
    expect(matchScale(150, 900, 600)).toBe(1);
    expect(matchScale(150, 390, 700)).toBe(1);
  });

  it('follows a change of the setting and of the window at once', () => {
    vi.stubGlobal('innerWidth', 1920);
    vi.stubGlobal('innerHeight', 1080);
    const root = document.createElement('div');
    const state = new SettingsState(() => memory(), root);
    const shown = (): string => root.style.getPropertyValue('--match-scale');
    expect(shown()).toBe('1');
    state.set({ scale: 150 });
    expect(state.matchScale).toBe(1.5);
    expect(shown()).toBe('1.5');
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 720);
    window.dispatchEvent(new Event('resize'));
    expect(state.matchScale).toBe(1.4);
    expect(shown()).toBe('1.4');
    // The screens outside a match keep the chosen one.
    expect(root.style.getPropertyValue('--ui-scale')).toBe('1.5');
  });
});

describe('SettingsState', () => {
  it('applies the saved settings to the root and the canvas code at once', () => {
    const root = document.createElement('div');
    const store = memory({
      [SETTINGS_STORAGE_KEY]: JSON.stringify({ scale: 125, motion: 'reduced', intro: 'off' }),
    });
    const state = new SettingsState(() => store, root);
    expect(state.intro).toBe('off');
    expect(root.style.getPropertyValue('--ui-scale')).toBe('1.25');
    expect(root.dataset.motion).toBe('reduced');
    expect(reducedMotion()).toBe(true);
  });

  it('a change is remembered and applied', () => {
    const root = document.createElement('div');
    const store = memory();
    const state = new SettingsState(() => store, root);
    expect(root.dataset.motion).toBe('full');
    state.set({ motion: 'reduced', scale: 150 });
    expect(root.dataset.motion).toBe('reduced');
    expect(root.style.getPropertyValue('--ui-scale')).toBe('1.5');
    expect(loadSettings(() => store)).toEqual({
      ...DEFAULT_SETTINGS,
      scale: 150,
      motion: 'reduced',
    });
    state.set({ motion: 'full' });
    expect(reducedMotion()).toBe(false);
    expect(root.dataset.motion).toBe('full');
  });

  it('hands the signs of the places to the map: names on and capacity off by default (#1107)', () => {
    const store = memory();
    const state = new SettingsState(() => store, document.createElement('div'));
    expect(mapSigns()).toEqual({ names: true, capacity: false });
    for (const names of [false, true]) {
      for (const capacity of [true, false]) {
        state.set({ cityNames: names, cityCapacity: capacity });
        expect(mapSigns()).toEqual({ names, capacity });
        const again = new SettingsState(() => store, document.createElement('div'));
        expect([again.cityNames, again.cityCapacity]).toEqual([names, capacity]);
      }
    }
  });

  it('keeps working without a storage', () => {
    const root = document.createElement('div');
    const state = new SettingsState(broken, root);
    state.set({ intro: 'off' });
    expect(state.intro).toBe('off');
  });
});
