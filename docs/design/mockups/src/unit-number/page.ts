/** The page of the mockup: one large view of the client's renderer at the size of a real screen. */
import type { PlayerColour } from '@client/protocol.gen.ts';
import { setMapSigns } from '@client/render/mapSigns.ts';
import { setReducedMotion } from '@client/render/motion.ts';
import { CONTRAST_COLOUR, PLAYER_COLOUR_IDS } from '@client/theme/tokens.ts';
import { here, type LookId } from './now.ts';
import { loadFilm, Stage, type Film, type MapData } from './stage.ts';

const LOOKS: readonly { id: LookId; name: string }[] = [
  { id: 'now', name: 'Today' },
  { id: 'A', name: 'A Large' },
  { id: 'B', name: 'B Two inks' },
  { id: 'C', name: 'C Foot' },
  { id: 'D', name: 'D Tab' },
  { id: 'E', name: 'E Larger helmet' },
];
/** The tick a frame opens at, and where the zoom goes to, world units. */
interface Frame {
  readonly film: string;
  readonly still: number;
  readonly x: number;
  readonly y: number;
}
const FRAMES: Readonly<Record<string, Frame>> = {
  'ridge.match': { film: 'ridge.match', still: 30, x: 1000, y: 620 },
  'narrows.match': { film: 'narrows.match', still: 40, x: 750, y: 466 },
  'ridge.fight': { film: 'ridge.fight', still: 215, x: 820, y: 900 },
  'ridge.cases': { film: 'ridge.cases', still: 1, x: 800, y: 620 },
  'narrows.cases': { film: 'narrows.cases', still: 1, x: 600, y: 466 },
};
const KINDS = [
  { id: 'match', name: 'Match' },
  { id: 'fight', name: 'Fight' },
  { id: 'cases', name: 'Every place taken' },
] as const;
const SCREENS: Readonly<Record<string, readonly [number, number]>> = { '1920x1080': [1920, 1080], '1280x720': [1280, 720] };
/** The closest the slider goes, css px per world unit. */
const CLOSE = 2.4;
type Flag = 'grey' | 'capacity' | 'still' | 'sharp';
const FLAGS: readonly [Flag, string][] = [
  ['grey', 'Grey'],
  ['capacity', 'City capacity'],
  ['still', 'Less motion'],
  ['sharp', 'High density'],
];

const state = {
  look: 'B' as LookId,
  map: 'ridge',
  kind: 'fight' as string,
  screen: '1920x1080',
  c: 'lapis' as PlayerColour,
  zoom: 0,
  t: 0,
  grey: false,
  capacity: false,
  still: false,
  sharp: false,
  more: false,
};

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as { maps: Record<string, MapData>; films: Record<string, string> };
const stage = new Stage();
const films: Record<string, Film> = {};
let playing = false;
let awake = 0;
let stopped = false;
let busy: Promise<void> = Promise.resolve();

const frameNow = (): Frame => FRAMES[`${state.map}.${state.kind}`] ?? { film: `${state.map}.${state.kind}`, still: 1, x: 0, y: 0 };
const run = (task: () => Promise<void>): Promise<void> => {
  busy = busy.then(task).catch((error: unknown) => {
    console.error(error);
  });
  return busy;
};

// --- The state in the address ---------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  state.look = LOOKS.find((x) => x.id === q.get('v'))?.id ?? 'B';
  const map = q.get('map');
  state.map = map !== null && map in data.maps ? map : 'ridge';
  const kind = q.get('frame') ?? 'fight';
  state.kind = `${state.map}.${kind}` in films ? kind : 'match';
  state.screen = (q.get('screen') ?? '') in SCREENS ? (q.get('screen') as string) : window.innerWidth < 1960 ? '1280x720' : '1920x1080';
  state.c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour')) ?? 'lapis';
  state.zoom = Math.min(1, Math.max(0, Number(q.get('zoom') ?? 0) || 0));
  state.t = q.has('t') ? Number(q.get('t')) || 0 : frameNow().still;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  if (!q.has('sharp') && !q.has('v')) state.sharp = window.devicePixelRatio > 1;
  state.more = q.has('more');
}
function write(): void {
  const q = [`v=${state.look}`, `map=${state.map}`, `frame=${state.kind}`, `screen=${state.screen}`, `zoom=${state.zoom.toFixed(3)}`, `t=${String(Math.round(stage.tick))}`];
  if (state.c !== 'lapis') q.push(`colour=${state.c}`);
  for (const [flag] of FLAGS) if (state[flag]) q.push(flag);
  if (state.more) q.push('more');
  history.replaceState(null, '', `#${q.join('&')}`);
}

// --- The view ---------------------------------------------------------------------------------------------

/** The scale of the whole map, measured once a scene. */
let whole = { x: 0, y: 0, scale: 1 };
function aim(): void {
  awake = 1500;
  if (state.zoom === 0) {
    stage.fit();
    return;
  }
  const f = frameNow();
  const k = Math.min(1, state.zoom * 2.5);
  const w = k * k * (3 - 2 * k);
  const scale = whole.scale * (CLOSE / whole.scale) ** state.zoom;
  stage.move({ x: whole.x + (f.x - whole.x) * w, y: whole.y + (f.y - whole.y) * w, scale });
  // Close up the middle of the screen is what matters, also in a small window.
  if (state.zoom > 0.15) centre();
}
function centre(): void {
  const h = $('host');
  h.scrollTo((h.scrollWidth - h.clientWidth) / 2, (h.scrollHeight - h.clientHeight) / 2);
}

function mark(): void {
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('look', state.look);
  press('map', state.map);
  press('kind', state.kind);
  press('screen', state.screen);
  press('colour', state.c);
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-kind]')) b.disabled = !(`${state.map}.${b.dataset['kind'] ?? ''}` in films);
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  const moves = (films[frameNow().film]?.snaps.length ?? 0) > 10;
  $<HTMLButtonElement>('play').disabled = !moves;
  $<HTMLInputElement>('scrub').disabled = !moves;
  $<HTMLInputElement>('scrub').max = String((films[frameNow().film]?.snaps.length ?? 1) - 1);
  $('play').textContent = playing ? 'Pause' : 'Play';
  $<HTMLInputElement>('zoom').value = String(state.zoom);
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${state.map}, ${LOOKS.find((x) => x.id === state.look)?.name ?? ''}`);
}

async function refresh(): Promise<void> {
  mark();
  setReducedMotion(state.still ? true : null);
  const [w, h] = SCREENS[state.screen] as readonly [number, number];
  stage.size(w, h, state.sharp ? Math.max(2, window.devicePixelRatio) : 1);
  $('screen').style.width = `${String(w)}px`;
  $('screen').style.height = `${String(h)}px`;
  here.look = state.look;
  here.capacity = state.capacity;
  setMapSigns({ names: true, capacity: state.capacity });
  const film = films[frameNow().film] as Film;
  const target = state.t;
  stage.tick = 0;
  await stage.show(film, data.maps[state.map] as MapData, [state.c, CONTRAST_COLOUR[state.c]]);
  stage.fit();
  whole = stage.camera;
  aim();
  if (film.snaps.length > 2) stage.walk(target);
  stage.settle();
  mark();
  write();
}
const update = (): void => {
  state.t = stage.tick;
  void run(refresh);
};

// --- The controls -----------------------------------------------------------------------------------------

function button(label: string, attr: string, value: string, into: string, act: () => void): void {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute(`data-${attr}`, value);
  b.setAttribute('aria-pressed', 'false');
  b.textContent = label;
  b.onclick = act;
  $(into).append(b);
}
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function controls(): void {
  for (const l of LOOKS) button(l.name, 'look', l.id, 'looks', () => {
    state.look = l.id;
    update();
  });
  const open = (): void => {
    playing = false;
    state.t = frameNow().still;
    void run(refresh);
  };
  for (const m of ['ridge', 'narrows']) button(upper(m), 'map', m, 'maps', () => {
    state.map = m;
    if (!(`${m}.${state.kind}` in films)) state.kind = 'match';
    open();
  });
  for (const k of KINDS) button(k.name, 'kind', k.id, 'frames', () => {
    state.kind = k.id;
    open();
  });
  for (const s of Object.keys(SCREENS)) button(s.replace('x', ' x '), 'screen', s, 'screens', () => {
    state.screen = s;
    update();
  });
  for (const c of PLAYER_COLOUR_IDS) button(upper(c), 'colour', c, 'colours', () => {
    state.c = c;
    update();
  });
  for (const [flag, label] of FLAGS) button(label, 'flag', flag, 'flags', () => {
    state[flag] = !state[flag];
    if (flag === 'grey') {
      mark();
      write();
    } else update();
  });
  $('more').onclick = () => {
    state.more = !state.more;
    mark();
    write();
  };
  $('play').onclick = () => {
    playing = !playing;
    if (playing && stage.tick >= (films[frameNow().film]?.snaps.length ?? 1) - 2) {
      state.t = 0;
      void run(refresh);
    }
    mark();
    write();
  };
  $<HTMLInputElement>('zoom').oninput = (e) => {
    state.zoom = Number((e.target as HTMLInputElement).value);
    aim();
    write();
  };
  $<HTMLInputElement>('scrub').onchange = (e) => {
    playing = false;
    state.t = Number((e.target as HTMLInputElement).value);
    void run(refresh);
  };
  // The wheel and a drag on the map are the client's own: the slider follows.
  $('view').addEventListener('wheel', () => {
    awake = 1500;
  });
  $('view').addEventListener('pointermove', () => {
    awake = 1500;
  });
}

let last = 0;
void run(async () => {
  await Promise.all(["700 15px 'EB Garamond'", "600 12px 'EB Garamond'", "800 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, 1920, 1080, 1);
  for (const [k, v] of Object.entries(data.films)) films[k] = await loadFilm(v);
  controls();
  read();
});
void run(refresh);
void busy.then(() => {
  centre();
  const step = (at: number): void => {
    const ms = Math.min(100, at - last);
    last = at;
    if (stopped) return;
    if (playing || awake > 0) {
      awake -= ms;
      if (playing) {
        const end = (films[frameNow().film]?.snaps.length ?? 1) - 1;
        stage.seek(Math.min(end, stage.tick + ms / 100));
        $<HTMLInputElement>('scrub').value = String(Math.round(stage.tick));
        if (stage.tick >= end) {
          playing = false;
          mark();
          write();
        }
      }
      stage.draw(ms);
      const z = Math.log(stage.camera.scale / whole.scale) / Math.log(CLOSE / whole.scale);
      if (Math.abs(z - state.zoom) > 0.002) {
        state.zoom = Math.min(1, Math.max(0, z));
        $<HTMLInputElement>('zoom').value = String(state.zoom);
      }
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
});
window.addEventListener('hashchange', () => {
  read();
  void run(refresh);
});

/** For the scripts that take the frames and measure. */
Object.assign(globalThis, {
  mockup: {
    stage,
    state,
    here,
    films,
    data,
    refresh: () => run(refresh),
    idle: () => busy,
    whole: () => whole,
    hold: () => {
      stopped = true;
      playing = false;
    },
  },
});
