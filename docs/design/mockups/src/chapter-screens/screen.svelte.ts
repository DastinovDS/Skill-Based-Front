/** The document inside the frame: one screen of the game at its real size. The page around it calls `show`. */
import { mount } from 'svelte';
import '@client/app/settingsState.svelte.ts';
import '@client/app.css';
import { setReducedMotion } from '@client/render/motion.ts';
import Screen from './Screen.svelte';
import type { State } from './states.ts';

const view = $state({ state: null as State | null, run: 0 });
let mounted = false;

declare global {
  interface Window { show: (state: State, onnote: (text: string) => void, scale?: number) => void }
}

window.show = (state, onnote, scale = 1) => {
  setReducedMotion(state.still);
  document.documentElement.dataset.motion = state.still ? 'reduced' : 'full';
  document.documentElement.style.setProperty('--ui-scale', String(scale));
  view.state = state;
  view.run += 1;
  if (mounted) return;
  mounted = true;
  mount(Screen, { target: document.body, props: { view: view as { state: State; run: number }, onnote } });
};
