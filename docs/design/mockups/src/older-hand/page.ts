/** The page around the game: what to look at, which version of it, at which size. */
import type { ColourIds } from '@client/render/style.ts';
import { BEST, ROWS, TODAY, type Hand, type Look, type Row } from './hand.ts';
import { MOMENTS } from './moments.ts';

const NAMES: Record<Row, { row: string; now: string; A: string; B: string }> = {
  pointer: { row: 'Pointer', now: 'Today', A: 'Barb', B: 'Barb and wake' },
  plate: { row: 'Plate', now: 'Today', A: 'Only when in part', B: 'Charges, always' },
  entry: { row: 'Out of the fog', now: 'Today', A: 'Cut and barb', B: 'Gate' },
  names: { row: 'Names', now: 'Today', A: 'Garamond', B: 'Cinzel' },
  counters: { row: 'Counters', now: 'Today', A: 'On a halo', B: 'On a plate' },
  time: { row: 'Travel time and bonus', now: 'Today', A: 'Seal', B: 'One plate' },
  split: { row: 'Dialog', now: 'Today', A: 'Scale', B: 'Cut the row' },
  terrain: { row: 'Ground and table', now: 'Today', A: 'Muted stone, words', B: 'Baked map, bars' },
};
const SIZES: Record<string, { name: string; w: number; h: number }> = {
  page: { name: 'This page', w: 0, h: 0 },
  small: { name: '960 × 600', w: 960, h: 600 },
  desktop: { name: '1280 × 800', w: 1280, h: 800 },
  large: { name: '1920 × 1080', w: 1920, h: 1080 },
};
const COLOURS: Record<string, ColourIds> = {
  lapis: ['lapis', 'minium'],
  glacier: ['glacier', 'madder'],
  violet: ['violet', 'shell'],
  minium: ['minium', 'glacier'],
};

const state: Record<string, string> = { moment: 'whole', size: 'page', scale: '1', colours: 'lapis', speed: '1', grey: '', still: '', ...BEST };
for (const [key, value] of new URLSearchParams(location.hash.slice(1))) if (key in state) state[key] = value;

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const frame = el<HTMLIFrameElement>('frame');
const host = el('host');
let playing = false;

const chosen = (): Hand => Object.fromEntries(ROWS.map((row) => [row, state[row] as Look])) as Hand;
const all = (want: Hand): boolean => ROWS.every((row) => state[row] === want[row]);

function button(name: string, pressed: boolean, onclick: () => void): HTMLButtonElement {
  const made = document.createElement('button');
  made.type = 'button';
  made.textContent = name;
  made.setAttribute('aria-pressed', String(pressed));
  made.onclick = onclick;
  return made;
}
function fill(box: HTMLElement, list: HTMLButtonElement[]): void {
  for (const old of box.querySelectorAll('button')) old.remove();
  box.append(...list);
}
const pick = (key: string, items: [string, string][], again = true): HTMLButtonElement[] =>
  items.map(([value, name]) => button(name, state[key] === value, () => {
    state[key] = value;
    draw(again);
  }));

function fit(): void {
  const { clientWidth: roomW, clientHeight: roomH } = el('stage');
  const size = SIZES[state['size'] ?? 'page'] ?? SIZES['page']!;
  const w = size.w === 0 ? roomW : size.w;
  const h = size.h === 0 ? roomH : size.h;
  const k = Math.min(1, roomW / w, roomH / h);
  frame.style.width = `${String(w)}px`;
  frame.style.height = `${String(h)}px`;
  frame.style.transform = k === 1 ? '' : `scale(${String(k)})`;
  host.style.width = `${String(w * k)}px`;
  host.style.height = `${String(h * k)}px`;
}

function run(on: boolean): void {
  playing = on;
  el('play').setAttribute('aria-pressed', String(on));
  el('play').textContent = on ? 'Stop' : 'Play';
  const game = frame.contentWindow?.game();
  game?.play(on ? 10 * Number(state['speed']) : 0);
}

function draw(show: boolean): void {
  const moment = MOMENTS[state['moment'] ?? 'whole'] ?? MOMENTS['whole']!;
  fill(el('moments'), pick('moment', Object.entries(MOMENTS).map(([id, m]) => [id, m.name])));
  const set = (want: Hand) => () => {
    Object.assign(state, want);
    draw(true);
  };
  fill(el('all'), [button('All today', all(TODAY), set(TODAY)), button('All new', all(BEST), set(BEST))]);
  el('rows').replaceChildren(...moment.rows.map((row) => {
    const box = document.createElement('div');
    box.className = 'group';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', NAMES[row].row);
    const label = document.createElement('span');
    label.textContent = NAMES[row].row;
    label.setAttribute('aria-hidden', 'true');
    box.append(label, ...pick(row, (['now', 'A', 'B'] as const).map((look) => [look, NAMES[row][look]])));
    return box;
  }));
  el('rows').hidden = moment.rows.length === 0;
  fill(el('sizes'), pick('size', Object.entries(SIZES).map(([id, s]) => [id, s.name])));
  fill(el('scales'), pick('scale', [['1', '100 %'], ['1.25', '125 %'], ['1.5', '150 %']]));
  fill(el('colours'), pick('colours', Object.entries(COLOURS).map(([id, [a, b]]) => [id, `${a}, ${b}`])));
  fill(el('speeds'), pick('speed', [['1', '1'], ['0.2', '1/5']], false));
  fill(el('flags'), [['grey', 'Grey'], ['still', 'Less motion']].map(([key, name]) => button(name!, state[key!] === '1', () => {
    state[key!] = state[key!] === '1' ? '' : '1';
    draw(key === 'still');
  })));
  document.body.classList.toggle('grey', state['grey'] === '1');
  history.replaceState(null, '', `#${new URLSearchParams(Object.entries(state).filter(([, v]) => v !== '')).toString()}`);
  fit();
  if (show) {
    frame.contentWindow?.show({ moment: state['moment']!, hand: chosen(), still: state['still'] === '1', scale: Number(state['scale']), colours: COLOURS[state['colours']!] ?? COLOURS['lapis']! });
    if (playing) setTimeout(() => run(true), 60);
  } else if (playing) run(true);
}

el('more').onclick = () => {
  const extra = el('extra');
  extra.hidden = !extra.hidden;
  el('more').setAttribute('aria-expanded', String(!extra.hidden));
  fit();
};
el('play').onclick = () => run(!playing);
addEventListener('resize', fit);

frame.onload = () => {
  void frame.contentWindow?.start(JSON.parse(el('data').textContent ?? '')).then(() => {
    draw(true);
    document.body.dataset['ready'] = '';
  });
};
const parts = JSON.parse(el('screen').textContent ?? '') as { css: string; js: string };
fit();
frame.srcdoc = `<!doctype html><html lang="en"><meta charset="utf-8"><style>${parts.css}</style><body><script>${parts.js}</scr` + `ipt></body></html>`;
