/** The page of the mockup: one large view of the client's renderer, the three looks as buttons. */
import { chevronBadgeSpec, helmetChipSpec } from '@client/render/bakedShapes.ts';
import { EntityKit, Token } from '@client/render/shapes.ts';
import { setReducedMotion } from '@client/render/motion.ts';
import { loadFilm, Stage, stage as staged, type Film, type PageData } from './engine.ts';
import { LINE_ZOOM, look, type PieceLook } from './look.ts';
import { check } from './story.ts';
import { lineViews } from './views/fightView.ts';

const LOOKS: readonly { id: PieceLook; key: string; name: string; line: string }[] = [
  { id: 'dark', key: '1', name: 'Dark', line: 'Solid: can shoot. Dark: its charge is spent.' },
  { id: 'gem', key: '2', name: 'Dark and charge', line: 'Solid with a charge: can shoot. Dark: its charge is spent.' },
  { id: 'hatch', key: '3', name: 'Hatched', line: 'Round 2. Solid: can shoot. Hatched: its charge is spent.' },
];
const BURNS = [
  { id: 'contact', name: 'At contact', line: 'The plains take a charge on contact, 2 s before the first shots.' },
  { id: 'today', name: 'Today', line: 'The plains take a charge in the moment of the first shots.' },
] as const;
type Burn = (typeof BURNS)[number]['id'];

interface Case {
  readonly name: string;
  readonly film: string;
  /** The middle of the view at the normal zoom, and where the case starts. */
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly main?: boolean;
}

const CASES: Readonly<Record<string, Case>> = {
  plains: { name: 'Plains', film: 'plains', x: 850, y: 900, from: 14, main: true },
  bounce: { name: 'Mountains', film: 'bounce', x: 700, y: 1010, from: 18, main: true },
  planned: { name: 'Planned attack', film: 'planned', x: 720, y: 330, from: 6, main: true },
  two: { name: 'Two roads', film: 'two', x: 840, y: 880, from: 18, main: true },
  front: { name: 'Three fights', film: 'front', x: 740, y: 350, from: 0, main: true },
  capital: { name: 'Capital, 10 units', film: 'capital', x: 200, y: 560, from: 10 },
  province: { name: 'Province', film: 'road', x: 640, y: 780, from: 14 },
  road: { name: 'On the road', film: 'road', x: 540, y: 640, from: 0 },
  held: { name: 'The city holds', film: 'held', x: 510, y: 870, from: 4 },
  unpaid: { name: 'No charge to capture', film: 'unpaid', x: 580, y: 250, from: 4 },
  onward: { name: 'New order at once', film: 'onward', x: 720, y: 330, from: 30 },
};
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, far: 0.6 };
/** A round is over on the picture this long after its tick. */
const DONE = 14;

const state = { v: 'dark' as PieceLook, today: false, burn: 'contact' as Burn, c: 'plains', z: 'normal', t: 0, grey: false, still: false, slow: false, more: false };
type Flag = 'slow' | 'grey' | 'still' | 'today';
const FLAGS: readonly [Flag, string][] = [
  ['slow', 'Half speed'],
  ['grey', 'Grey'],
  ['still', 'Reduced motion'],
  ['today', 'T0 Today’s arena'],
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as PageData;
const stage = new Stage(data);
const films: Record<string, Film> = {};
let playing = false;
/** Paused, the view is drawn this many ms longer (what still fades settles), then the page rests. */
let awake = 0;
/** Play stops here (the step by a round). */
let stop: number | null = null;
let busy: Promise<void> = Promise.resolve();

const caseNow = (): Case => CASES[state.c] as Case;
const filmName = (burn: Burn): string => {
  const name = `${caseNow().film}.${burn}`;
  return name in films ? name : caseNow().film;
};
const filmNow = (): Film => films[filmName(state.burn)] as Film;

/** The ticks at which a step ends: every line-up has opened, every round and every end is through. */
function steps(): number[] {
  const stories = staged(filmNow(), data.map).stories;
  // The last round ends with the survivors under one helmet, then comes the end of the fight.
  const all = stories.flatMap((s) => [s.start + 9, ...s.rounds.map((r) => (r === s.endTick ? (s.helms[0]?.t1 ?? r + DONE) + 1 : r + DONE)), s.over + 2]);
  return [...new Set(all.filter((t) => t > 0 && t < stage.length))].sort((a, b) => a - b);
}

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const v = LOOKS.find((x) => x.key === q.get('look'));
  const burn = BURNS.find((x) => x.id === q.get('burn'));
  const c = q.get('case');
  const z = q.get('zoom');
  const t = q.get('t');
  if (v !== undefined) state.v = v.id;
  if (burn !== undefined) state.burn = burn.id;
  if (c !== null && c in CASES) state.c = c;
  if (z !== null && z in ZOOMS) state.z = z;
  state.t = t !== null && Number.isFinite(Number(t)) ? Number(t) : caseNow().from;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.more = q.has('more') || state.today || state.grey || state.still || state.slow || caseNow().main !== true;
}

function write(): void {
  const q = [`look=${LOOKS.find((x) => x.id === state.v)?.key ?? '1'}`, `burn=${state.burn}`, `case=${state.c}`, `zoom=${state.z}`, `t=${String(Math.round(stage.tick))}`];
  for (const [flag] of FLAGS) if (state[flag]) q.push(flag);
  if (state.more) q.push('more');
  history.replaceState(null, '', `#${q.join('&')}`);
}

// --- The view ------------------------------------------------------------------------------------------

/** Runs one after another: a change of the variant builds the scene again. */
function run(task: () => Promise<void>): Promise<void> {
  busy = busy.then(task).catch((error: unknown) => {
    console.error(error);
  });
  return busy;
}

function aim(): void {
  awake = 1500;
  const c = caseNow();
  stage.look(c.x, c.y, ZOOMS[state.z] as number);
}

async function load(film: Film, t: number): Promise<void> {
  stage.tick = 0;
  await stage.show(film, state.today ? 'T0' : 'line', state.v);
  aim();
  await stage.jump(Math.min(t, film.snaps.length - 1));
}

function mark(): void {
  awake = 1500;
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`))
      b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('v', state.today ? '' : state.v);
  press('burn', state.burn);
  press('case', state.c);
  press('zoom', state.z);
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  // The switch has nothing to say where no plains are fought over.
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-burn]')) b.disabled = !(`${caseNow().film}.contact` in films);
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('play').textContent = playing ? 'Pause' : 'Play';
  const v = LOOKS.find((x) => x.id === state.v);
  const line = state.today ? 'Today’s arena beside the city.' : v?.line;
  const plains = `${caseNow().film}.contact` in films ? BURNS.find((x) => x.id === state.burn)?.line : undefined;
  $('cap').textContent = [line, plains].filter((x) => x !== undefined).join(' ');
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${caseNow().name}, ${state.today ? 'today' : (v?.name ?? '')}`);
}

async function refresh(): Promise<void> {
  mark();
  setReducedMotion(state.still ? true : null);
  await load(filmNow(), state.t);
  stage.settle();
  $<HTMLInputElement>('scrub').max = String(stage.length);
  write();
}

const update = (): void => {
  void run(refresh);
};

// --- The controls -----------------------------------------------------------------------------------------

function button(label: string, attr: string, value: string, into: string, act: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute(`data-${attr}`, value);
  b.setAttribute('aria-pressed', 'false');
  b.textContent = label;
  b.onclick = act;
  $(into).append(b);
  return b;
}
const keep = (): void => {
  state.t = stage.tick;
};

for (const v of LOOKS)
  button(`${v.key} ${v.name}`, 'v', v.id, 'vars', () => {
    keep();
    state.v = v.id;
    state.today = false;
    update();
  });
for (const x of BURNS) {
  const b = button(x.name, 'burn', x.id, 'burns', () => {
    state.burn = x.id;
    state.t = caseNow().from;
    playing = true;
    stop = null;
    update();
  });
  if (x.id === 'today') b.className = 'ref';
}
for (const z of Object.keys(ZOOMS))
  button(z.charAt(0).toUpperCase() + z.slice(1), 'zoom', z, 'zooms', () => {
    keep();
    const before = (ZOOMS[state.z] as number) >= LINE_ZOOM;
    state.z = z;
    if (before !== (ZOOMS[z] as number) >= LINE_ZOOM) {
      update();
      return;
    }
    aim();
    mark();
    write();
  });
for (const [id, c] of Object.entries(CASES))
  button(c.name, 'case', id, c.main === true ? 'cases' : 'morecases', () => {
    state.c = id;
    state.t = c.from;
    playing = true;
    stop = null;
    update();
  });
for (const [flag, label] of FLAGS)
  button(label, 'flag', flag, 'flags', () => {
    state[flag] = !state[flag];
    if (flag === 'today') {
      keep();
      update();
      return;
    }
    setReducedMotion(state.still ? true : null);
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
  stop = null;
  if (playing && stage.tick >= stage.length)
    void run(async () => {
      await stage.jump(caseNow().from);
      aim();
    });
  mark();
  write();
};
$('next').onclick = () => {
  stop = steps().find((t) => t > stage.tick + 1) ?? stage.length;
  playing = true;
  mark();
};
$('back').onclick = () => {
  playing = false;
  const to = steps().filter((t) => t < stage.tick - 1).at(-1) ?? caseNow().from;
  void run(async () => {
    await stage.jump(to);
    aim();
    stage.settle();
    mark();
    write();
  });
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
    await stage.jump(t);
    if (stage.rebuilt) aim();
    mark();
    write();
  });
};

let last = 0;
let quiet = false;
void run(async () => {
  await Promise.all(["700 12px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, $('host'));
  for (const [k, v] of Object.entries(data.cases)) films[k] = await loadFilm(v);
  read();
  playing = !location.hash.includes('t=') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
});
update();
void busy.then(() => {
  const step = (now: number): void => {
    const ms = Math.min(100, now - last);
    last = now;
    if (quiet) return;
    if (playing || awake > 0) {
      awake -= ms;
      if (playing) {
        stage.seek(Math.min(stop ?? Infinity, stage.tick + (ms / 100) * (state.slow ? 0.5 : 1)));
        if (stage.tick >= (stop ?? stage.length)) {
          playing = false;
          stop = null;
          mark();
          write();
        }
      }
      stage.draw(ms);
      scrub.value = String(Math.round(stage.tick));
      scrub.setAttribute('aria-valuetext', `${(stage.tick / 10).toFixed(1)} s`);
      $('clock').textContent = `${(stage.tick / 10).toFixed(1)} s`;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
});
window.addEventListener('resize', () => {
  awake = 1500;
});
window.addEventListener('hashchange', () => {
  read();
  update();
});

/** For the scripts that take the frames and check the numbers. */
Object.assign(globalThis, {
  mockup: {
    st: stage,
    films,
    ready: busy,
    idle: () => busy,
    hold: (on: boolean) => {
      quiet = on;
      playing = false;
    },
    staged,
    check,
    data,
    look,
    lineViews,
    setReducedMotion,
    helmetChipSpec,
    chevronBadgeSpec,
    Token,
    EntityKit,
  },
});
