/** The page of the mockup: one large view of the client's renderer, the signs as buttons. */
import type { PlayerColour } from '@client/protocol.gen.ts';
import { setReducedMotion } from '@client/render/motion.ts';
import { PLAYER_COLOUR_IDS } from '@client/theme/tokens.ts';
import { road } from '../bounce-and-roads/roads.ts';
import { loadFilm, Stage, type Film, type MapData } from '../bounce-and-roads/stage.ts';
import { here } from '../unit-number/now.ts';
import { LOOKS } from './looks.ts';
import { chosen, signs } from './signs.ts';
import { MOMENTS, OTHERS, STORY, type Moment } from './states.ts';

const SIGNS: readonly { id: string; name: string }[] = [
  ...Object.entries(LOOKS).map(([id, look]) => ({ id, name: look?.name ?? id })),
  { id: 'today', name: 'Today' },
];
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, fit: 0 };
const SIDES = ['Attacker', 'Defender'];
/** How long the sign rests. */
const RESTS: readonly [string, string, number | null][] = [
  ['5', '5 s', 50],
  ['home', 'Until home', null],
];

const state = {
  v: 'line',
  m: 'one',
  side: 0,
  z: 'normal',
  rest: 'home',
  c: 'lapis' as PlayerColour,
  t: 0,
  grey: false,
  still: false,
  slow: false,
  more: false,
};
type Flag = 'grey' | 'still';
const FLAGS: readonly [Flag, string][] = [
  ['grey', 'Grey'],
  ['still', 'Less motion'],
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as { maps: Record<string, MapData>; films: Record<string, string> };
const stage = new Stage(data.maps);
const films: Record<string, Film> = {};
let playing = false;
/** Paused, the view is drawn this many ms longer (what still fades settles), then the page rests. */
let awake = 0;
let busy: Promise<void> = Promise.resolve();
road.v = 'B';
here.look = 'B';

const moment = (): Moment => MOMENTS.find((m) => m.id === state.m) ?? (MOMENTS[0] as Moment);
const filmNow = (): Film => films[`${moment().film}.${String(moment().attacker === state.side ? 0 : 1)}`] as Film | undefined;

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  state.v = SIGNS.find((x) => x.id === q.get('sign'))?.id ?? state.v;
  state.m = MOMENTS.find((x) => x.id === q.get('at'))?.id ?? 'one';
  state.side = q.get('side') === '1' ? 1 : 0;
  const z = q.get('zoom');
  state.z = z !== null && z in ZOOMS ? z : 'normal';
  state.rest = RESTS.find(([id]) => id === q.get('rest'))?.[0] ?? 'home';
  state.c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour')) ?? 'lapis';
  const t = q.get('t');
  state.t = t !== null && t !== '' && Number.isFinite(Number(t)) ? Number(t) : moment().from;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.slow = q.has('slow');
  state.more = q.has('more') || state.grey || state.still || state.c !== 'lapis' || OTHERS.some((x) => x.id === state.m);
}

function write(): void {
  const q = [`sign=${state.v}`, `at=${state.m}`, `side=${String(state.side)}`, `zoom=${state.z}`, `rest=${state.rest}`, `colour=${state.c}`];
  q.push(`t=${String(Math.round(stage.tick))}`);
  for (const [flag] of FLAGS) if (state[flag]) q.push(flag);
  if (state.slow) q.push('slow');
  if (state.more) q.push('more');
  history.replaceState(null, '', `#${q.join('&')}`);
}

// --- The view ------------------------------------------------------------------------------------------

/** Runs one after another: a change of the fight builds the scene again. */
function run(task: () => Promise<void>): Promise<void> {
  busy = busy.then(task).catch((error: unknown) => {
    console.error(error);
  });
  return busy;
}

function aim(): void {
  awake = 1500;
  if (filmNow() === undefined) return;
  const zoom = ZOOMS[state.z] as number;
  const at = stage.mapOf(filmNow()).nodes[moment().node];
  if (zoom === 0 || at === undefined) stage.fit();
  else stage.look(at.x, at.y, zoom);
}

function choose(): void {
  chosen.v = state.v;
  chosen.rest = RESTS.find(([id]) => id === state.rest)?.[2] ?? null;
}

async function load(t: number): Promise<void> {
  choose();
  here.tokens.clear();
  await stage.show(filmNow(), state.c, signs);
  aim();
  stage.run(t);
  aim();
}

function mark(): void {
  awake = 1500;
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('v', state.v);
  press('at', state.m);
  press('side', String(state.side));
  press('zoom', state.z);
  press('rest', state.rest);
  press('colour', state.c);
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('slow').setAttribute('aria-pressed', String(state.slow));
  $('play').textContent = playing ? 'Pause' : 'Play';
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${moment().name}, ${SIGNS.find((x) => x.id === state.v)?.name ?? ''}`);
  const scrub = $<HTMLInputElement>('scrub');
  scrub.min = String(moment().from);
  scrub.max = String(moment().to);
}

const update = (): void => {
  void run(async () => {
    mark();
    setReducedMotion(state.still ? true : null);
    await load(state.t);
    write();
  });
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
const keep = (): void => {
  state.t = stage.tick;
};
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const go = (m: Moment): void => {
  state.m = m.id;
  state.t = m.from;
  playing = true;
  update();
};

for (const v of SIGNS)
  button(v.name, 'v', v.id, 'signs', () => {
    state.v = v.id;
    // A sign plays when it is picked.
    go(moment());
  });
for (const [list, into] of [[STORY, 'story'], [OTHERS, 'others']] as const)
  for (const m of list)
    button(m.name, 'at', m.id, into, () => {
      go(m);
    });
SIDES.forEach((name, s) => {
  button(name, 'side', String(s), 'sides', () => {
    keep();
    state.side = s;
    update();
  });
});
for (const z of Object.keys(ZOOMS))
  button(z === 'fit' ? 'Whole map' : capital(z), 'zoom', z, 'zooms', () => {
    state.z = z;
    aim();
    mark();
    write();
  });
for (const [id, name] of RESTS)
  button(name, 'rest', id, 'rests', () => {
    state.rest = id;
    choose();
    mark();
    write();
  });
for (const c of PLAYER_COLOUR_IDS)
  button(capital(c), 'colour', c, 'colours', () => {
    keep();
    state.c = c;
    update();
  });
for (const [flag, label] of FLAGS)
  button(label, 'flag', flag, 'flags', () => {
    keep();
    state[flag] = !state[flag];
    if (flag === 'still') update();
    mark();
    write();
  });
$('more').onclick = () => {
  state.more = !state.more;
  mark();
  write();
};
$('play').onclick = () => {
  playing = !playing;
  mark();
  write();
};
$('slow').onclick = () => {
  state.slow = !state.slow;
  mark();
  write();
};
const scrub = $<HTMLInputElement>('scrub');
let wanted: number | null = null;
scrub.oninput = () => {
  playing = false;
  const queued = wanted !== null;
  wanted = Number(scrub.value);
  if (queued) return;
  void run(async () => {
    const t = wanted;
    wanted = null;
    if (t === null) return;
    // Backwards the fight is told again from the start of the film.
    if (t < stage.tick) await load(t);
    else stage.run(t);
    mark();
    write();
  });
};

let last = 0;
let held = false;
void run(async () => {
  await Promise.all(["800 17px 'EB Garamond'", "700 17px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, $('host'));
  here.screen = (stage as unknown as { sprites: { screen: typeof here.screen } }).sprites.screen;
  for (const [k, v] of Object.entries(data.films)) films[k] = await loadFilm(k, v);
  read();
  playing = !location.hash.includes('t=') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
});
update();
void busy.then(() => {
  let turning = false;
  const step = (at: number): void => {
    const ms = Math.min(100, at - last);
    last = at;
    requestAnimationFrame(step);
    if (held || turning || !(playing || awake > 0)) return;
    awake -= ms;
    if (playing) {
      stage.play(Math.min(moment().to, stage.tick + (ms / 100) * (state.slow ? 0.25 : 1)));
      if (stage.tick >= moment().to) {
        // The same fight again.
        turning = true;
        state.t = moment().from;
        update();
        void busy.then(() => {
          turning = false;
        });
        return;
      }
    }
    stage.draw(ms);
    scrub.value = String(Math.round(stage.tick));
    const s = Math.max(0, stage.tick - moment().from) / 10;
    scrub.setAttribute('aria-valuetext', `${s.toFixed(1)} s`);
    $('clock').textContent = `${s.toFixed(1)} s`;
  };
  requestAnimationFrame(step);
});
window.addEventListener('resize', () => {
  aim();
});
// `More` takes height from the view: the renderer only listens to the window.
new ResizeObserver(() => {
  window.dispatchEvent(new Event('resize'));
}).observe($('host'));
window.addEventListener('hashchange', () => {
  read();
  update();
});

/** For the scripts that take the frames and check the numbers. */
Object.assign(globalThis, {
  mockup: {
    stage,
    films,
    state,
    chosen,
    signs,
    here,
    setReducedMotion,
    MOMENTS,
    SIGNS,
    ZOOMS,
    idle: () => busy,
    hold: (on: boolean) => {
      held = on;
      playing = false;
    },
  },
});
