/** The page of the mockup: one large view of the client's renderer, the variants as buttons. */
import { setReducedMotion } from '@client/render/motion.ts';
import type { MapFile, PlayerColour } from '@client/protocol.gen.ts';
import type { MapInteraction } from '@client/render/interaction.ts';
import { CAPTION } from '@client/render/nameLayout.ts';
import { CONTRAST_COLOUR, PLAYER_COLOUR_IDS } from '@client/theme/tokens.ts';
import { loadFilm, Stage, stage as staged, type Film, type PageData } from '../fight-line-up/engine.ts';
import { LINE_ZOOM, look } from '../fight-line-up/look.ts';
import { StoryTeller } from '../fight-line-up/story.ts';
import { lineViews } from '../fight-line-up/views/fightView.ts';
import { FIGHT, LOOKS, SIZES, type Size } from './looks.ts';
import { now, type VariantId } from './now.ts';
import { findSeats, type NameSize } from './seats.ts';
import { footprint } from './stackView.ts';
import { MOMENTS, type Moment } from './states.ts';
import { gate, Timeline } from './timeline.ts';

const VARIANTS: readonly { id: VariantId; name: string; text: string }[] = [
  { id: 'T0', name: 'T0 Today', text: 'The client as it is: the barracks on a base with a socket per unit.' },
  { id: 'A', name: 'A Steps', text: 'Three parts, one a second: the brim, the lining, the shell. The dotted helmets are the queue.' },
];
/** `fit`: the whole map of the client at 1280 x 800. */
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, fit: 0.6 };

const state = { v: 'A' as VariantId, m: 'three', z: 'normal', s: 27 as Size, c: 'lapis' as PlayerColour, pale: true, t: 0, grey: false, still: false, slow: false, more: false };
type Flag = 'grey' | 'still';
const FLAGS: readonly [Flag, string][] = [
  ['grey', 'Grey'],
  ['still', 'Reduced motion'],
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as PageData;
const stage = new Stage(data);
// The client's own ring round the selected city.
const acts = stage as unknown as { interaction(): MapInteraction };
const quiet = acts.interaction().overlay();
acts.interaction = () => ({
  overlay: () => ({ ...quiet, selection: moment().selected === undefined ? null : { kind: 'node', id: moment().selected } }),
  click: () => undefined,
  hover: () => undefined,
}) as unknown as MapInteraction;
interface Reel {
  readonly raw: Film;
  /** The film with the client's own recruit marks gated off, and what the stacks are drawn from. */
  readonly film: Film;
  /** The same with less motion: nothing flies, so a made unit counts at once. */
  readonly still: Film;
  readonly timeline: Timeline;
}
const reels: Record<string, Reel> = {};
let playing = false;
/** Paused, the view is drawn this many ms longer (what still fades settles), then the page rests. */
let awake = 0;
let busy: Promise<void> = Promise.resolve();

const moment = (): Moment => MOMENTS.find((m) => m.id === state.m) ?? (MOMENTS[0] as Moment);
const reel = (): Reel => reels[moment().film] as Reel;
const filmNow = (): Film => (state.v === 'T0' ? reel().raw : state.still ? reel().still : reel().film);

const canvas = document.createElement('canvas').getContext('2d');
const nameSize: NameSize = (text) => {
  if (canvas === null) return { width: 60, height: 18 };
  canvas.font = `${CAPTION.city.weight} ${String(CAPTION.city.fontSize)}px system-ui, sans-serif`;
  return { width: canvas.measureText(text).width + CAPTION.strokePx, height: 18 };
};
const seatsOf = (map: MapFile): ReturnType<typeof findSeats> => findSeats(map, footprint, nameSize);

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const v = VARIANTS.find((x) => x.id === q.get('v'));
  const m = MOMENTS.find((x) => x.id === q.get('at'));
  const z = q.get('zoom');
  const t = q.get('t');
  const s = SIZES.find((x) => String(x) === q.get('size'));
  const c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour'));
  if (s !== undefined) state.s = s;
  if (c !== undefined) state.c = c;
  // Only for the frames before and after: the pale colours without the change.
  state.pale = !q.has('flat');
  if (v !== undefined) state.v = v.id;
  if (m !== undefined) state.m = m.id;
  if (z !== null && z in ZOOMS) state.z = z;
  state.t = t !== null && t !== '' && Number.isFinite(Number(t)) ? Number(t) : moment().from;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.slow = q.has('slow');
  state.more = q.has('more') || state.grey || state.still;
}

function write(): void {
  const q = [`v=${state.v}`, `at=${state.m}`, `zoom=${state.z}`, `size=${String(state.s)}`, `colour=${state.c}`, `t=${String(Math.round(stage.tick))}`];
  for (const [flag] of FLAGS) if (state[flag]) q.push(flag);
  if (!state.pale) q.push('flat');
  if (state.slow) q.push('slow');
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
  const m = moment();
  stage.look(m.x, m.y, ZOOMS[m.zoom ?? state.z] as number);
}

async function load(t: number): Promise<void> {
  const r = reel();
  now.v = state.v;
  now.size = state.s;
  now.pale = state.pale;
  look.colours = [state.c, CONTRAST_COLOUR[state.c]];
  now.map = data.map;
  now.timeline = r.timeline;
  now.view = (i) => r.raw.snaps[Math.min(r.raw.snaps.length - 1, Math.max(0, i))]?.view ?? null;
  now.seats = state.v === 'T0' ? null : seatsOf(data.map);
  stage.tick = 0;
  await stage.show(filmNow(), state.v === 'T0' ? 'T0' : 'line', 'soft');
  aim();
  await stage.jump(t);
}

function mark(): void {
  awake = 1500;
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('v', state.v);
  press('at', state.m);
  press('zoom', moment().zoom ?? state.z);
  press('size', String(state.s));
  press('colour', state.c);
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-zoom]')) b.disabled = moment().zoom !== undefined;
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('slow').setAttribute('aria-pressed', String(state.slow));
  $('play').textContent = playing ? 'Pause' : 'Play';
  const v = VARIANTS.find((x) => x.id === state.v);
  $('cap').textContent = v?.text ?? '';
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${moment().name}, ${v?.name ?? ''}`);
  const scrub = $<HTMLInputElement>('scrub');
  scrub.min = String(moment().from);
  scrub.max = String(moment().to);
}

async function refresh(): Promise<void> {
  mark();
  setReducedMotion(state.still ? true : null);
  await load(state.t);
  stage.settle();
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

for (const v of VARIANTS) {
  button(v.name, 'v', v.id, 'vars', () => {
    keep();
    state.v = v.id;
    update();
  });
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
for (const s of SIZES)
  button(`${String(s)} px`, 'size', String(s), 'sizes', () => {
    keep();
    state.s = s;
    update();
  });
for (const c of PLAYER_COLOUR_IDS)
  button(c.charAt(0).toUpperCase() + c.slice(1), 'colour', c, 'colours', () => {
    keep();
    state.c = c;
    update();
  });
for (const m of MOMENTS)
  button(m.name, 'at', m.id, 'states', () => {
    state.m = m.id;
    state.t = m.from;
    playing = true;
    update();
  });
for (const [flag, label] of FLAGS)
  button(label, 'flag', flag, 'extra', () => {
    state[flag] = !state[flag];
    if (flag === 'still') {
      keep();
      update();
      return;
    }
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
  if (playing && stage.tick >= moment().to) {
    state.t = moment().from;
    update();
  }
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
    await stage.jump(t);
    if (stage.rebuilt) aim();
    mark();
    write();
  });
};

/** The story goes on with the next moment. */
function onward(): void {
  const i = MOMENTS.findIndex((m) => m.id === state.m);
  const next = MOMENTS[i + 1];
  if (next === undefined) {
    playing = false;
    mark();
    write();
    return;
  }
  state.m = next.id;
  state.t = next.from;
  update();
}

let last = 0;
let held = false;
void run(async () => {
  await Promise.all(["700 12px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, $('host'));
  for (const [k, v] of Object.entries(data.cases)) {
    const film = await loadFilm(v);
    const raw: Film = { ...film, drawn: film.snaps };
    const timeline = new Timeline(film, new StoryTeller(data.map, film.snaps, film.events).tell());
    reels[k] = { raw, film: gate(film, timeline), still: gate(film, timeline, true), timeline };
  }
  read();
  playing = !location.hash.includes('t=') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
});
update();
void busy.then(() => {
  let turning = false;
  const step = (at: number): void => {
    const ms = Math.min(100, at - last);
    last = at;
    if (held) return;
    if ((playing || awake > 0) && !turning) {
      awake -= ms;
      if (playing) {
        stage.seek(Math.min(moment().to, stage.tick + (ms / 100) * (state.slow ? 0.25 : 1)));
        if (stage.tick >= moment().to) {
          turning = true;
          onward();
          void busy.then(() => {
            turning = false;
          });
        }
      }
      stage.draw(ms);
      scrub.value = String(Math.round(stage.tick));
      const s = Math.max(0, stage.tick - moment().from) / 10;
      scrub.setAttribute('aria-valuetext', `${s.toFixed(1)} s`);
      $('clock').textContent = `${s.toFixed(1)} s`;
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
    reels,
    state,
    now,
    look,
    LOOKS,
    FIGHT,
    MOMENTS,
    seatsOf,
    staged,
    lineViews,
    data,
    idle: () => busy,
    update,
    hold: (on: boolean) => {
      held = on;
      playing = false;
    },
  },
});
