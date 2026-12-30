/** The document inside the frame: the game at its real size. The page around it calls `show`. */
import { mount } from 'svelte';
import type { UiScale } from '@client/app/settings.ts';
import { settings } from '@client/app/settingsState.svelte.ts';
import '@client/app.css';
import type { ColourIds } from '@client/render/style.ts';
import { unpack, type Data, type Film } from './film.ts';
import { hand, type Hand } from './hand.ts';
import { MOMENTS, type Moment } from './moments.ts';
import Screen from './Screen.svelte';

export interface State {
  moment: string;
  hand: Hand;
  still: boolean;
  scale: number;
  colours: ColourIds;
}
export interface Shown {
  moment: Moment;
  colours: ColourIds;
  /** Where the camera stood in the last version of the same moment. */
  camera: { x: number; y: number; scale: number } | null;
  at: number;
  run: number;
}
export interface Game {
  camera(): { x: number; y: number; scale: number } | null;
  at(): number;
  seek(at: number): void;
  play(speed: number): void;
  ready(): boolean;
  /** For the measurements (`pointer.mjs`). */
  scene(): unknown;
}

const shown = $state<{ now: Shown | null }>({ now: null });
let film: Film | null = null;
let last = '';
let run = 0;
const box: { game: Game | null } = { game: null };

declare global {
  interface Window {
    start: (data: Data) => Promise<void>;
    show: (state: State) => void;
    game: () => Game | null;
  }
}
window.start = async (data) => {
  await Promise.all(["700 16px 'EB Garamond'", "600 16px 'EB Garamond'", '700 16px Cinzel'].map((f) => document.fonts.load(f)));
  film = await unpack(data.film);
  mount(Screen, { target: document.body, props: { shown, data, film, box } });
};
window.show = (state) => {
  settings.set({ scale: (state.scale * 100) as UiScale, motion: state.still ? 'reduced' : 'full' });
  Object.assign(hand, state.hand);
  const moment = MOMENTS[state.moment] as Moment;
  const same = last === state.moment;
  last = state.moment;
  run += 1;
  shown.now = { moment, colours: state.colours, camera: same ? (box.game?.camera() ?? null) : null, at: same ? (box.game?.at() ?? moment.at) : moment.at, run };
};
window.game = () => box.game;
