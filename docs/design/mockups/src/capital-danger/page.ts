/** The page of the mockup: one large view of the client's renderer, the variations as buttons. */
import { setReducedMotion } from '@client/render/motion.ts';
import type { GeoFile } from '@client/map/geography.ts';
import type { MapFile, PlayerColour } from '@client/protocol.gen.ts';
import { CAPTION } from '@client/render/nameLayout.ts';
import { territoryOf } from '@client/render/territory.ts';
import { CONTRAST_COLOUR, PLAYER_COLOUR_IDS } from '@client/theme/tokens.ts';
import { loadFilm, Stage, type Film, type PageData } from '../fight-line-up/engine.ts';
import { LINE_ZOOM, look } from '../fight-line-up/look.ts';
import { StoryTeller } from '../fight-line-up/story.ts';
import { now } from '../recruit-at-city/now.ts';
import { findSeats, type NameSize } from '../recruit-at-city/seats.ts';
import { footprint } from '../recruit-at-city/stackView.ts';
import { gate, Timeline } from '../recruit-at-city/timeline.ts';
import { lineViews } from '../fight-line-up/views/fightView.ts';
import { Arcs } from './arcs.ts';
import { cap, screenNow, type SignId } from './cap.ts';
import { Danger } from './danger.ts';
import { EdgeCities } from './edgeCities.ts';
import { Land } from './land.ts';
import { MOMENTS, OTHERS, STORY, type Moment } from './states.ts';

const VARIANTS: readonly { id: SignId; name: string }[] = [
  { id: 'T0', name: 'Today' },
  { id: 'R1', name: 'Round 1' },
  { id: '1', name: '1 Neatline' },
  { id: '2', name: '2 Hatch' },
  { id: '3', name: '3 Rays' },
  { id: '4', name: '4 Swelled line' },
  { id: '5', name: '5 Cord' },
];
/** `fit`: the whole map of the client at 1280 x 800. */
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, fit: 0.6 };

interface MapData {
  readonly map: MapFile;
  readonly geo: GeoFile;
  readonly background: string;
}
interface Reel {
  readonly raw: Film;
  /** The film with the client's own recruit marks gated off; the same with less motion. */
  readonly film: Film;
  readonly still: Film;
  readonly timeline: Timeline;
  readonly danger: Danger;
}

const state = { v: '1' as SignId, m: 'in', z: 'normal', c: 'lapis' as PlayerColour, t: 0, grey: false, still: false, slow: false, more: false };
type Flag = 'grey' | 'still';
const FLAGS: readonly [Flag, string][] = [
  ['grey', 'Grey'],
  ['still', 'Less motion'],
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as { maps: Record<string, MapData>; films: Record<string, string> };
const mapOf = (m: Moment): string => m.film.split('.')[0] as string;
const pageData = (name: string): PageData => ({ ...(data.maps[name] as MapData), cases: {} });
const stage = new Stage(pageData('ridge'));
const inner = stage as unknown as { data: PageData };
const arcs = new Arcs(document.querySelector<SVGSVGElement>('#arcs') as SVGSVGElement);
const cities = new EdgeCities(document.querySelector<SVGSVGElement>('#arcs') as SVGSVGElement);
const reels: Record<string, Reel> = {};
const lands: Record<string, { node: number; land: Land }> = {};
let onMap = 'ridge';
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

/** The own capital of a map and its land. */
function landOn(name: string, node?: number): { node: number; land: Land } {
  const { map, geo } = data.maps[name] as MapData;
  const id = node ?? map.nodes.findIndex((n) => n.capital_of === 0);
  const { cells, edges } = territoryOf(map, geo);
  const city = map.nodes[id] as { x: number; y: number };
  const roads = map.edges.flatMap((e) => {
    const far = e.a === id ? map.nodes[e.b] : e.b === id ? map.nodes[e.a] : undefined;
    return far === undefined ? [] : [Math.atan2(far.y - city.y, far.x - city.x)];
  });
  return { node: id, land: new Land(cells[id] ?? [], edges.filter((e) => e.cell === id), city, roads) };
}

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const v = VARIANTS.find((x) => x.id === q.get('v'));
  const m = MOMENTS.find((x) => x.id === q.get('at'));
  const z = q.get('zoom');
  const t = q.get('t');
  const c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour'));
  state.c = c ?? 'lapis';
  if (v !== undefined) state.v = v.id;
  if (m !== undefined) state.m = m.id;
  state.z = z !== null && z in ZOOMS ? z : 'normal';
  state.t = t !== null && t !== '' && Number.isFinite(Number(t)) ? Number(t) : moment().from;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.slow = q.has('slow');
  state.more = q.has('more') || state.grey || state.still || OTHERS.some((x) => x.id === state.m);
}

function write(): void {
  const q = [`v=${state.v}`, `at=${state.m}`, `zoom=${state.z}`, `colour=${state.c}`, `t=${String(Math.round(stage.tick))}`];
  for (const [flag] of FLAGS) if (state[flag]) q.push(flag);
  if (state.slow) q.push('slow');
  if (state.more) q.push('more');
  history.replaceState(null, '', `#${q.join('&')}`);
}

// --- The view ------------------------------------------------------------------------------------------

/** Runs one after another: a change of the variation builds the scene again. */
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
  const name = mapOf(moment());
  const { map } = data.maps[name] as MapData;
  if (name !== onMap) {
    inner.data = pageData(name);
    // Whose land a point is, for the line-ups (`Stage` reads it once).
    new Stage(inner.data);
    onMap = name;
  }
  const own = (lands[name] ??= landOn(name));
  const places = map.nodes.map((n) => ({ x: n.x, y: n.y, name: n.name, city: n.kind !== 'province' }));
  Object.assign(cap, { v: state.v, places, node: own.node, land: own.land, danger: r.danger, forced: moment().forced ?? null, still: state.still });
  now.v = state.v === 'T0' ? 'T0' : 'A';
  look.colours = [state.c, CONTRAST_COLOUR[state.c]];
  now.map = map;
  now.timeline = r.timeline;
  now.view = (i) => r.raw.snaps[Math.min(r.raw.snaps.length - 1, Math.max(0, i))]?.view ?? null;
  now.seats = state.v === 'T0' ? null : findSeats(map, footprint, nameSize);
  stage.tick = 0;
  await stage.show(filmNow(), state.v === 'T0' ? 'T0' : 'line', 'soft');
  aim();
  await stage.jump(t);
}

/** The other cities out of view: today's arcs, or the city at the edge that comes instead of them. */
function drawArcs(): void {
  const { map } = data.maps[mapOf(moment())] as MapData;
  const { width, height } = stage.app.screen;
  const place = (n: number): { x: number; y: number } => stage.place(map.nodes[n]?.x ?? 0, map.nodes[n]?.y ?? 0);
  if (state.v === 'T0') {
    cities.clear();
    arcs.draw(reel().raw, stage.tick, { left: 0, top: cap.top, right: width, bottom: height }, place, state.still);
    return;
  }
  arcs.clear();
  cities.draw(reel().raw, stage.tick, { x0: 0, y0: cap.top, x1: width, y1: height }, place);
}

function mark(): void {
  awake = 1500;
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('v', state.v);
  press('at', state.m);
  press('zoom', moment().zoom ?? state.z);
  press('colour', state.c);
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('slow').setAttribute('aria-pressed', String(state.slow));
  $('play').textContent = playing ? 'Pause' : 'Play';
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${moment().name}, ${VARIANTS.find((x) => x.id === state.v)?.name ?? ''}`);
  const scrub = $<HTMLInputElement>('scrub');
  scrub.min = String(moment().from);
  scrub.max = String(moment().to);
}

async function refresh(): Promise<void> {
  mark();
  setReducedMotion(state.still ? true : null);
  await load(state.t);
  stage.settle();
  drawArcs();
  write();
}
const update = (): void => {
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
const keep = (): void => {
  state.t = stage.tick;
};
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

for (const v of VARIANTS) {
  button(v.name, 'v', v.id, 'vars', () => {
    keep();
    state.v = v.id;
    update();
  });
}
for (const z of Object.keys(ZOOMS))
  button(capital(z), 'zoom', z, 'zooms', () => {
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
for (const c of PLAYER_COLOUR_IDS)
  button(capital(c), 'colour', c, 'colours', () => {
    keep();
    state.c = c;
    update();
  });
for (const [list, into] of [[STORY, 'story'], [OTHERS, 'others']] as const)
  for (const m of list)
    button(m.name, 'at', m.id, into, () => {
      state.m = m.id;
      state.t = m.from;
      playing = true;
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
    await stage.jump(t);
    if (stage.rebuilt) aim();
    mark();
    write();
  });
};

/** The story goes round: the capital in view, then out of view; any other moment repeats. */
function onward(): void {
  const i = STORY.findIndex((m) => m.id === state.m);
  const next = i < 0 ? moment() : (STORY[(i + 1) % STORY.length] as Moment);
  state.m = next.id;
  state.t = next.from;
  update();
}

let last = 0;
let held = false;
void run(async () => {
  await Promise.all(["700 17px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, $('host'));
  screenNow.size = () => ({ w: stage.app.screen.width, h: stage.app.screen.height });
  for (const [k, v] of Object.entries(data.films)) {
    const { map } = data.maps[k.split('.')[0] as string] as MapData;
    const film = await loadFilm(v);
    const timeline = new Timeline(film, new StoryTeller(map, film.snaps, film.events).tell());
    const danger = new Danger(film.snaps.map((s) => s.view), map, map.nodes.findIndex((n) => n.capital_of === 0));
    reels[k] = { raw: { ...film, drawn: film.snaps }, film: gate(film, timeline), still: gate(film, timeline, true), timeline, danger };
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
      drawArcs();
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
    cap,
    data,
    landOn,
    lineViews,
    MOMENTS,
    idle: () => busy,
    update,
    aim,
    draw: () => {
      stage.draw(16);
      drawArcs();
    },
    hold: (on: boolean) => {
      held = on;
      playing = false;
    },
  },
});
