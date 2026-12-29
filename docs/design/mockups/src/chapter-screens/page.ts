/** The page around the screen: what to show, at which size. */
import { MOMENTS, OUTCOMES, TIES, type State } from './states.ts';

const SIZES: Record<string, { name: string; w: number; h: number; more?: boolean }> = {
  desktop: { name: 'Desktop', w: 1280, h: 800 },
  phone: { name: 'Phone', w: 390, h: 844 },
  sideways: { name: 'Phone sideways', w: 844, h: 390 },
  phone360: { name: 'Phone 360 × 640', w: 360, h: 640, more: true },
  small: { name: '1024 × 640', w: 1024, h: 640, more: true },
  low: { name: '1280 × 720', w: 1280, h: 720, more: true },
  large: { name: '1920 × 1080', w: 1920, h: 1080, more: true },
  tablet: { name: 'Tablet 768 × 1024', w: 768, h: 1024, more: true },
};
const SCREENS = { select: 'Chapter select', result: 'Chapter result', popup: 'Entry popup' };

const narrow = window.innerWidth < 700;
const state = {
  screen: 'select', moment: 'middle', outcome: 'one', tie: 'slab', size: narrow ? 'phone' : 'desktop', still: false, fails: false, grey: false, scale: '1',
};
type Key = keyof typeof state;
for (const [key, value] of new URLSearchParams(location.hash.slice(1)))
  if (key in state) (state as Record<string, unknown>)[key] = value === 'true' ? true : value === 'false' ? false : value;

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const frame = el<HTMLIFrameElement>('frame');
const host = el('host');
let noteTimer = 0;

function note(text: string): void {
  if (text === 'chapters') {
    const chapter = OUTCOMES[state.outcome]?.chapter;
    state.screen = 'select';
    state.moment = chapter === 'defence' ? 'after5' : chapter === 'supply-distribution' ? 'all' : 'middle';
    draw(true);
    return;
  }
  const line = el('note');
  line.textContent = text;
  line.hidden = false;
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => { line.hidden = true; }, 2200);
}

function buttons(id: string, key: Key, items: [string, string][]): void {
  const box = el(id);
  for (const old of box.querySelectorAll('button')) old.remove();
  for (const [value, name] of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.setAttribute('aria-pressed', String(String(state[key]) === value));
    button.onclick = () => {
      (state as Record<string, unknown>)[key] = value;
      draw(key !== 'size');
    };
    box.append(button);
  }
}
function flags(): void {
  const box = el('flags');
  box.replaceChildren();
  for (const [key, name] of [['grey', 'Grey'], ['still', 'Less motion'], ['fails', 'Start fails']] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.setAttribute('aria-pressed', String(state[key]));
    button.onclick = () => { state[key] = !state[key]; draw(key !== 'grey'); };
    box.append(button);
  }
}

function fit(): void {
  const size = SIZES[state.size] ?? SIZES['desktop']!;
  const room = el('stage').clientWidth;
  // On a phone the phone form fills the page as it would in the game.
  const w = narrow && state.size.startsWith('phone') ? Math.max(340, room) : size.w;
  const k = Math.min(1, room / w);
  frame.style.width = `${String(w)}px`;
  frame.style.height = `${String(size.h)}px`;
  frame.style.transform = `scale(${String(k)})`;
  host.style.width = `${String(w * k)}px`;
  host.style.height = `${String(size.h * k)}px`;
}

function draw(show: boolean): void {
  buttons('screens', 'screen', Object.entries(SCREENS));
  const moments: Record<string, { name: string }> = state.screen === 'result' ? OUTCOMES : state.screen === 'select' ? MOMENTS : {};
  buttons('moments', state.screen === 'result' ? 'outcome' : 'moment', Object.entries(moments).map(([id, m]) => [id, m.name]));
  buttons('ties', 'tie', Object.entries(TIES));
  buttons('sizes', 'size', Object.entries(SIZES).filter(([, s]) => !s.more).map(([id, s]) => [id, s.name]));
  buttons('sizes2', 'size', Object.entries(SIZES).filter(([, s]) => s.more).map(([id, s]) => [id, s.name]));
  buttons('scales', 'scale', [['1', '100 %'], ['1.25', '125 %'], ['1.5', '150 %']]);
  flags();
  el('ties').hidden = state.screen !== 'select';
  el('again').hidden = state.screen === 'popup' || state.still;
  document.body.classList.toggle('grey', state.grey);
  fit();
  history.replaceState(null, '', `#${new URLSearchParams(Object.entries(state).map(([a, b]) => [a, String(b)])).toString()}`);
  if (show) frame.contentWindow?.show(state as unknown as State, note, Number(state.scale));
}

el('more').onclick = () => {
  const extra = el('extra');
  extra.hidden = !extra.hidden;
  el('more').setAttribute('aria-expanded', String(!extra.hidden));
};
el('again').onclick = () => { draw(true); };
addEventListener('resize', fit);

frame.onload = () => { draw(true); document.body.dataset['ready'] = ''; };
const parts = JSON.parse(el('screen').textContent) as { css: string; js: string };
frame.srcdoc = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${parts.css}</style><body><script>${parts.js}</scr` + `ipt></body></html>`;
