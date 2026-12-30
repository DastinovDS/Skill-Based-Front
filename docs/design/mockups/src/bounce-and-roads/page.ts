/** The page of the mockup: one large view of the client's renderer, the variants of both parts as buttons. */
import type { PlayerColour } from '@client/protocol.gen.ts';
import { setReducedMotion } from '@client/render/motion.ts';
import { PLAYER_COLOUR_IDS } from '@client/theme/tokens.ts';
import { bounceSigns, chosen, type BounceId } from './bounce.ts';
import { lay, LIES, type LieId } from './lies.ts';
import { road, type RoadId } from './roads.ts';
import { loadFilm, Stage, type Film, type MapData } from './stage.ts';
import { MAPS, MOMENTS, OTHERS, STORY, type Moment } from './states.ts';

type Part = 'bounce' | 'roads';
const PARTS: readonly { id: Part; name: string }[] = [
  { id: 'bounce', name: 'A bounce' },
  { id: 'roads', name: 'Own roads' },
];
const BOUNCES: readonly { id: BounceId; name: string }[] = [
  { id: 'today', name: 'Today' },
  { id: 'A', name: 'A Barred' },
  { id: 'B', name: 'B Broken spear' },
  { id: 'C', name: 'C Glanced off' },
];
const ROADS: readonly { id: RoadId; name: string }[] = [
  { id: 'today', name: 'Today' },
  { id: 'A', name: 'A Two rules' },
  { id: 'B', name: 'B Inlay' },
  { id: 'C', name: 'C Grey road' },
];
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, fit: 0 };
const SIDES: Readonly<Record<Part, readonly string[]>> = { bounce: ['Attacker', 'Defender'], roads: ['Side 1', 'Side 2'] };
/** Which of the two players of a film attacks. */
const ATTACKER: Readonly<Record<string, 0 | 1>> = { quiet: 0, losses: 1, three: 0, many: 0, taken: 1, unpaid: 1, dead: 1 };

const state = {
  part: 'bounce' as Part,
  b: 'C' as BounceId,
  r: 'B' as RoadId,
  m: 'quiet',
  side: 0,
  z: 'near',
  lie: 'none' as LieId,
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

const moment = (): Moment => MOMENTS.find((m) => m.id === state.m) ?? (MOMENTS[0] as Moment);
const viewer = (): 0 | 1 => ((ATTACKER[moment().id] ?? 0) === state.side ? 0 : 1);
const filmNow = (): Film => films[`${moment().film}.${String(viewer())}`] as Film;

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const one = <T extends string>(key: string, list: readonly { id: T }[], other: T): T =>
    list.find((x) => x.id === q.get(key))?.id ?? other;
  state.part = one('part', PARTS, 'bounce');
  state.b = one('bounce', BOUNCES, state.b);
  state.r = one('roads', ROADS, state.r);
  state.m = one('at', MOMENTS, state.part === 'roads' ? 'ridge' : 'quiet');
  state.lie = one('lies', LIES, 'none');
  state.side = q.get('side') === '1' ? 1 : 0;
  const z = q.get('zoom');
  state.z = z !== null && z in ZOOMS ? z : state.part === 'roads' ? 'fit' : 'near';
  state.c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour')) ?? 'lapis';
  const t = q.get('t');
  state.t = t !== null && t !== '' && Number.isFinite(Number(t)) ? Number(t) : moment().from;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.slow = q.has('slow');
  state.more = q.has('more') || state.grey || state.still || state.lie !== 'none' || OTHERS.some((x) => x.id === state.m);
}

function write(): void {
  const q = [`part=${state.part}`, `bounce=${state.b}`, `roads=${state.r}`, `at=${state.m}`, `side=${String(state.side)}`];
  q.push(`zoom=${state.z}`, `lies=${state.lie}`, `colour=${state.c}`, `t=${String(Math.round(stage.tick))}`);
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
  const zoom = ZOOMS[state.z] as number;
  const at = stage.mapOf(filmNow()).nodes[moment().node];
  if (zoom === 0 || at === undefined) stage.fit();
  else stage.look(at.x, at.y, zoom);
}

function choose(): void {
  chosen.v = state.b;
  road.v = state.r;
  const film = filmNow();
  stage.overlay = lay(state.lie, stage.mapOf(film), film.snaps[Math.max(0, Math.floor(stage.tick) - film.first)], film.me);
}

async function load(t: number): Promise<void> {
  chosen.v = state.b;
  road.v = state.r;
  stage.overlay = null;
  await stage.show(filmNow(), state.c, bounceSigns);
  aim();
  stage.run(t);
  aim();
  choose();
}

function mark(): void {
  awake = 1500;
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('part', state.part);
  press('b', state.b);
  press('r', state.r);
  press('at', state.m);
  press('side', String(state.side));
  press('zoom', state.z);
  press('lies', state.lie);
  press('colour', state.c);
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  const roads = state.part === 'roads';
  for (const id of ['bounces', 'story', 'others']) $(id).hidden = roads;
  for (const id of ['roads', 'maps', 'lies']) $(id).hidden = !roads;
  document.querySelectorAll('[data-side]').forEach((b, i) => {
    b.textContent = SIDES[state.part][i] ?? '';
  });
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('slow').setAttribute('aria-pressed', String(state.slow));
  $('play').textContent = playing ? 'Pause' : 'Play';
  document.documentElement.classList.toggle('grey', state.grey);
  const name = roads ? ROADS.find((x) => x.id === state.r)?.name : BOUNCES.find((x) => x.id === state.b)?.name;
  $('view').setAttribute('aria-label', `${moment().name}, ${name ?? ''}`);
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
/** The scene stays, only the choice changes. */
const light = (change: () => void) => (): void => {
  change();
  choose();
  mark();
  write();
};

for (const p of PARTS)
  button(p.name, 'part', p.id, 'parts', () => {
    if (state.part === p.id) return;
    state.part = p.id;
    state.lie = 'none';
    state.z = p.id === 'roads' ? 'fit' : 'near';
    go((p.id === 'roads' ? MAPS : STORY)[0] as Moment);
  });
for (const v of BOUNCES) button(v.name, 'b', v.id, 'bounces', light(() => (state.b = v.id)));
for (const v of ROADS) button(v.name, 'r', v.id, 'roads', light(() => (state.r = v.id)));
for (const l of LIES) button(l.name, 'lies', l.id, 'lies', light(() => (state.lie = l.id)));
for (const [list, into] of [[STORY, 'story'], [OTHERS, 'others'], [MAPS, 'maps']] as const)
  for (const m of list)
    button(m.name, 'at', m.id, into, () => {
      go(m);
    });
for (const s of [0, 1])
  button('', 'side', String(s), 'sides', () => {
    keep();
    state.side = s;
    update();
  });
for (const z of Object.keys(ZOOMS))
  button(z === 'fit' ? 'Whole map' : capital(z), 'zoom', z, 'zooms', () => {
    state.z = z;
    aim();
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
  await Promise.all(["700 17px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, $('host'));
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
    road,
    bounceSigns,
    lay,
    setReducedMotion,
    MOMENTS,
    update,
    idle: () => busy,
    hold: (on: boolean) => {
      held = on;
      playing = false;
    },
  },
});
