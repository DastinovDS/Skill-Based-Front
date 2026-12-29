import { afterEach, describe, expect, it } from 'vitest';
import { mapSigns } from '../render/mapSigns.ts';
import { reducedMotion, setReducedMotion } from '../render/motion.ts';
import {
  DEFAULT_SETTINGS,
  loadSettings,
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
