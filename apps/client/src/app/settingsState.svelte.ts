/**
 * The display settings of the page (#871), reactive and applied to the document at once:
 *
 * - the interface scale is the root CSS variable `--ui-scale` (front.css zooms the screens before
 *   and after a match with it); over the map it is `matchScale`, as `--match-scale`: the pieces of the
 *   HUD that are bound to no point of the map take it as their `zoom` (ui-style 67);
 * - the motion choice overrides `prefers-reduced-motion` for the canvas code (`render/motion.ts`)
 *   and sets `data-motion="reduced" | "full"` on the root, which the stylesheets read instead of
 *   the media query; under `system` the attribute follows the media query when it changes;
 * - the signs of the places go to the map (`render/mapSigns.ts`), which fades them in or out;
 * - the opening scene choice is read by RootApp when the entry screen shows.
 */
import { setMapSigns } from '../render/mapSigns.ts';
import { reducedMotion, setReducedMotion } from '../render/motion.ts';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  matchScale,
  motionOverride,
  saveSettings,
  scaleValue,
  type IntroChoice,
  type Motion,
  type Settings,
  type UiScale,
} from './settings.ts';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

export class SettingsState {
  scale = $state<UiScale>(DEFAULT_SETTINGS.scale);
  motion = $state<Motion>(DEFAULT_SETTINGS.motion);
  intro = $state<IntroChoice>(DEFAULT_SETTINGS.intro);
  cityNames = $state<boolean>(DEFAULT_SETTINGS.cityNames);
  cityCapacity = $state<boolean>(DEFAULT_SETTINGS.cityCapacity);

  /** The scale of the interface over the map in this window: 1 to 1.5. */
  matchScale = $state(1);

  readonly #storage: () => Storage;
  readonly #root: HTMLElement | null;

  constructor(
    storage: () => Storage = () => window.localStorage,
    root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement,
  ) {
    this.#storage = storage;
    this.#root = root;
    const saved = loadSettings(storage);
    this.scale = saved.scale;
    this.motion = saved.motion;
    this.intro = saved.intro;
    this.cityNames = saved.cityNames;
    this.cityCapacity = saved.cityCapacity;
    this.apply();
    // The system setting can change while the page is open (and the shots emulate it).
    const query = typeof matchMedia === 'function' ? matchMedia(REDUCED_QUERY) : null;
    query?.addEventListener('change', () => {
      this.apply();
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => {
        this.#fitMatch();
      });
    }
  }

  /** Changes some settings, remembers them and applies them to the page. */
  set(patch: Partial<Settings>): void {
    if (patch.scale !== undefined) this.scale = patch.scale;
    if (patch.motion !== undefined) this.motion = patch.motion;
    if (patch.intro !== undefined) this.intro = patch.intro;
    if (patch.cityNames !== undefined) this.cityNames = patch.cityNames;
    if (patch.cityCapacity !== undefined) this.cityCapacity = patch.cityCapacity;
    const { scale, motion, intro, cityNames, cityCapacity } = this;
    saveSettings(this.#storage, { scale, motion, intro, cityNames, cityCapacity });
    this.apply();
  }

  /** Puts the settings on the page: the canvas override, the root attribute and variable. */
  apply(): void {
    setReducedMotion(motionOverride(this.motion));
    setMapSigns({ names: this.cityNames, capacity: this.cityCapacity });
    this.#fitMatch();
    const root = this.#root;
    if (root === null) return;
    root.style.setProperty('--ui-scale', scaleValue(this.scale));
    root.dataset.motion = reducedMotion() ? 'reduced' : 'full';
  }

  /** The chosen scale as far as the window has room for it. */
  #fitMatch(): void {
    if (typeof window === 'undefined') return;
    this.matchScale = matchScale(this.scale, window.innerWidth, window.innerHeight);
    this.#root?.style.setProperty('--match-scale', String(this.matchScale));
  }
}

/** The settings of the page. */
export const settings = new SettingsState();
