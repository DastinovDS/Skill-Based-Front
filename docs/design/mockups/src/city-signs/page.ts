/** The page of the mockup: one large view of the client's renderer; the arrangements, the looks and the signs as buttons. */
import { setReducedMotion } from '@client/render/motion.ts';
import type { GeoFile } from '@client/map/geography.ts';
import type { MapFile, PlayerColour } from '@client/protocol.gen.ts';
import type { MapInteraction } from '@client/render/interaction.ts';
import { CAPTION } from '@client/render/nameLayout.ts';
import { CONTRAST_COLOUR, PLAYER_COLOUR_IDS } from '@client/theme/tokens.ts';
import { loadFilm, Stage, type Film, type PageData } from '../fight-line-up/engine.ts';
import { LINE_ZOOM, look } from '../fight-line-up/look.ts';
import { StoryTeller } from '../fight-line-up/story.ts';
import { now } from '../recruit-at-city/now.ts';
import { findSeats, type NameSize } from '../recruit-at-city/seats.ts';
import { footprint } from '../recruit-at-city/stackView.ts';
import { gate, Timeline } from '../recruit-at-city/timeline.ts';
import { here } from './now.ts';
import { marksNow, type PlaceId } from './places.ts';
import { ARRANGEMENTS, SIGNS, signs, type ArrangementId, type Level, type SignId, type Way } from './signs.ts';
import { MOMENTS, type Moment } from './states.ts';

type SetId = 'today' | ArrangementId;
const LOOKS: readonly { id: PlaceId; name: string; text: string }[] = [
  { id: 'now', name: 'As today', text: 'The ring and the store as they are.' },
  { id: 'A', name: 'A Firm', text: 'The same cells and charges with a least size, on a dark ground of their own.' },
  { id: 'B', name: 'B Boxes', text: 'Compartments: what is there lies in them in the player’s colour.' },
  { id: 'C', name: 'C Bar', text: 'The ring is only a wall; the room is a straight bar of cells under the city.' },
  { id: 'D', name: 'D Figures', text: 'The room left and the store are written.' },
  { id: 'E', name: 'E Count', text: 'As A, and the units of the places there are written beside the ring.' },
];
/** `fit`: the whole map of the client at 1280 x 800. */
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, fit: 0.6 };
const KEY = 'v';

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
}

const state = {
  set: 'core' as SetId,
  look: 'E' as PlaceId,
  m: 'busy',
  z: 'normal',
  c: 'lapis' as PlayerColour,
  way: 'moment' as Way,
  /** The signs the reader turned round against the arrangement. */
  turned: new Set<SignId>(),
  t: 0,
  grey: false,
  still: false,
  more: false,
};
type Flag = 'grey' | 'still';
const FLAGS: readonly [Flag, string][] = [
  ['grey', 'Grey'],
  ['still', 'Less motion'],
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as { maps: Record<string, MapData>; films: Record<string, string> };
const mapOf = (m: Moment): string => m.film.split('.')[0] as string;
const pageData = (name: string): PageData => ({ ...(data.maps[name] as MapData), cases: {} });
let onMap = Object.keys(data.maps)[0] as string;
const stage = new Stage(pageData(onMap));
const inner = stage as unknown as { data: PageData; interaction(): MapInteraction };
const quiet = inner.interaction().overlay();
// The client's own marks of the selected place and of the one under the pointer.
inner.interaction = () =>
  ({
    overlay: () => ({
      ...quiet,
      selection: signs.selected === null ? null : { kind: 'node', id: signs.selected },
      hover: null,
    }),
    click: () => undefined,
    hover: () => undefined,
  }) as unknown as MapInteraction;
const reels: Record<string, Reel> = {};
let playing = false;
/** Paused, the view is drawn this many ms longer (what still fades settles), then the page rests. */
let awake = 0;
let busy: Promise<void> = Promise.resolve();

const moment = (): Moment => MOMENTS.find((m) => m.id === state.m) ?? (MOMENTS[0] as Moment);
const reel = (): Reel => reels[moment().film] as Reel;
const today = (): boolean => state.set === 'today';
const zoomNow = (): number => ZOOMS[state.z] as number;

const canvas = document.createElement('canvas').getContext('2d');
const nameSize: NameSize = (text) => {
  if (canvas === null) return { width: 60, height: 18 };
  canvas.font = `${CAPTION.city.weight} ${String(CAPTION.city.fontSize)}px system-ui, sans-serif`;
  return { width: canvas.measureText(text).width + CAPTION.strokePx, height: 18 };
};

/** The level of a sign: the arrangement's, or turned round by the reader. */
function levelOf(id: SignId): Level {
  const levels = ARRANGEMENTS.find((a) => a.id === state.set)?.levels;
  const own = levels?.[id] ?? 'always';
  if (!state.turned.has(id)) return own;
  return own === 'always' ? 'moment' : 'always';
}

/** Hands the choice to the views; nothing is built again. */
function hand(): void {
  here.today = today();
  here.look = today() ? 'now' : state.look;
  signs.active = !today();
  signs.way = state.way;
  signs.still = state.still;
  for (const { id } of SIGNS) signs.levels[id] = levelOf(id);
}

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const m = MOMENTS.find((x) => x.id === q.get('at'));
  const z = q.get('zoom');
  const t = q.get('t');
  state.set = q.get('set') === 'today' ? 'today' : (ARRANGEMENTS.find((x) => x.id === q.get('set'))?.id ?? 'core');
  state.look = LOOKS.find((x) => x.id === q.get('look'))?.id ?? 'E';
  state.c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour')) ?? 'lapis';
  state.way = q.get('way') === 'key' ? 'key' : 'moment';
  state.turned = new Set(SIGNS.map((s) => s.id).filter((id) => (q.get('turned') ?? '').split(',').includes(id)));
  if (m !== undefined) state.m = m.id;
  state.z = z !== null && z in ZOOMS ? z : state.m === 'map' ? 'fit' : 'normal';
  state.t = t !== null && t !== '' && Number.isFinite(Number(t)) ? Number(t) : moment().still;
  signs.selected = q.has('selected') ? Number(q.get('selected')) : null;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.more = q.has('more') || state.grey || state.still || state.turned.size > 0 || state.way === 'key';
}

function write(): void {
  const q = [`set=${state.set}`, `look=${state.look}`, `at=${state.m}`, `zoom=${state.z}`, `t=${String(Math.round(stage.tick))}`];
  if (state.c !== 'lapis') q.push(`colour=${state.c}`);
  if (state.way === 'key') q.push('way=key');
  if (state.turned.size > 0) q.push(`turned=${[...state.turned].join(',')}`);
  if (signs.selected !== null) q.push(`selected=${String(signs.selected)}`);
  for (const [flag] of FLAGS) if (state[flag]) q.push(flag);
  if (state.more) q.push('more');
  history.replaceState(null, '', `#${q.join('&')}`);
}

// --- The view ------------------------------------------------------------------------------------------

/** Runs one after another: another film or another client builds the scene again. */
function run(task: () => Promise<void>): Promise<void> {
  busy = busy.then(task).catch((error: unknown) => {
    console.error(error);
  });
  return busy;
}

function aim(): void {
  awake = 1500;
  const m = moment();
  // The whole map is seen from its middle.
  const { width, height } = (data.maps[mapOf(m)] as MapData).map.meta;
  if (state.z === 'fit') stage.look(width / 2, height / 2, zoomNow());
  else stage.look(m.x, m.y, zoomNow());
}

const viewNow = (): Reel['raw']['snaps'][number]['view'] | null => {
  const { snaps } = reel().raw;
  return snaps[Math.min(snaps.length - 1, Math.max(0, Math.floor(stage.tick + 1e-6)))]?.view ?? null;
};

/** One frame: what matters now, then the client. */
function frame(ms: number): void {
  signs.see(viewNow());
  signs.step(ms);
  stage.draw(ms);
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
  hand();
  signs.setMap(map);
  now.v = today() ? 'T0' : 'A';
  look.colours = [state.c, CONTRAST_COLOUR[state.c]];
  now.map = map;
  now.timeline = r.timeline;
  now.view = (i) => r.raw.snaps[Math.min(r.raw.snaps.length - 1, Math.max(0, i))]?.view ?? null;
  now.seats = today() ? null : findSeats(map, footprint, nameSize);
  stage.tick = 0;
  await stage.show(today() ? r.raw : state.still ? r.still : r.film, today() ? 'T0' : 'line', 'soft');
  aim();
  await stage.jump(t);
}

function mark(): void {
  awake = 1500;
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('set', state.set);
  press('look', today() ? 'now' : state.look);
  press('at', state.m);
  press('zoom', state.z);
  press('colour', state.c);
  press('way', state.way);
  for (const { id } of SIGNS) document.querySelector(`[data-sign="${id}"]`)?.setAttribute('aria-pressed', String(today() || levelOf(id) === 'always'));
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-look],[data-sign],[data-way]')) b.disabled = today();
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('play').textContent = playing ? 'Pause' : 'Play';
  const set = ARRANGEMENTS.find((x) => x.id === state.set);
  const how = state.way === 'key' ? `Hold ${KEY.toUpperCase()} for the rest.` : 'Point at a city for the rest.';
  $('cap').textContent = today() ? 'The client as it is.' : `${set?.text ?? ''} ${SIGNS.some((s) => levelOf(s.id) !== 'always') ? how : ''}`.trim();
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${moment().name}, ${set?.name ?? 'Today'}. The arrow keys go from place to place, Enter selects.`);
  const scrub = $<HTMLInputElement>('scrub');
  scrub.min = String(moment().from);
  scrub.max = String(moment().to);
}

async function refresh(): Promise<void> {
  mark();
  setReducedMotion(state.still ? true : null);
  await load(state.t);
  signs.see(viewNow());
  signs.step(0);
  stage.settle();
  mark();
  write();
}
const update = (): void => {
  void run(refresh);
};
/** A change that only the views need to know. */
const turn = (): void => {
  hand();
  mark();
  write();
};

// --- The controls -----------------------------------------------------------------------------------------

function button(label: string, attr: string, value: string, into: string, act: () => void, title?: string): void {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute(`data-${attr}`, value);
  b.setAttribute('aria-pressed', 'false');
  b.textContent = label;
  if (title !== undefined) b.title = title;
  b.onclick = act;
  $(into).append(b);
}
const keep = (): void => {
  state.t = stage.tick;
};
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

for (const s of [{ id: 'today' as SetId, name: 'Today' }, ...ARRANGEMENTS])
  button(s.name, 'set', s.id, 'sets', () => {
    keep();
    const other = today() !== (s.id === 'today');
    state.set = s.id;
    state.turned.clear();
    if (other) update();
    else turn();
  });
for (const l of LOOKS)
  button(l.name, 'look', l.id, 'looks', () => {
    state.look = l.id;
    turn();
  }, l.text);
for (const m of MOMENTS)
  button(m.name, 'at', m.id, 'moments', () => {
    const wide = m.id === 'map' || state.m === 'map';
    state.m = m.id;
    state.t = m.still;
    if (wide) state.z = m.id === 'map' ? 'fit' : 'normal';
    signs.selected = null;
    update();
  });
for (const z of Object.keys(ZOOMS))
  button(capital(z), 'zoom', z, 'zooms', () => {
    keep();
    const before = zoomNow() >= LINE_ZOOM;
    state.z = z;
    if (before !== zoomNow() >= LINE_ZOOM) {
      update();
      return;
    }
    aim();
    mark();
    write();
  });
for (const s of SIGNS)
  button(s.name, 'sign', s.id, 'signs', () => {
    if (state.turned.has(s.id)) state.turned.delete(s.id);
    else state.turned.add(s.id);
    turn();
  }, `Held back, it shows when: ${s.moment}`);
for (const [way, name] of [['moment', 'When it matters, or on hover'], ['key', `While ${KEY.toUpperCase()} is held`]] as const)
  button(name, 'way', way, 'ways', () => {
    state.way = way;
    turn();
  });
for (const [flag, label] of FLAGS)
  button(label, 'flag', flag, 'flags', () => {
    keep();
    state[flag] = !state[flag];
    if (flag === 'still') update();
    else turn();
  });
for (const c of PLAYER_COLOUR_IDS)
  button(capital(c), 'colour', c, 'colours', () => {
    keep();
    state.c = c;
    update();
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

/** The place under the pointer: the nearest one within its ring and the signs round it. */
function under(e: PointerEvent): number | null {
  const box = $('view').getBoundingClientRect();
  const { map } = data.maps[onMap] as MapData;
  let best: number | null = null;
  let near = 24 + 22 * zoomNow();
  for (const n of map.nodes) {
    const at = stage.place(n.x, n.y);
    const d = Math.hypot(at.x - (e.clientX - box.x), at.y - (e.clientY - box.y));
    if (d < near) [best, near] = [n.id, d];
  }
  return best;
}
$('view').addEventListener('pointermove', (e) => {
  const at = under(e);
  if (at === signs.hover) return;
  signs.hover = at;
  $('view').style.cursor = at === null ? '' : 'pointer';
  awake = 1500;
});
$('view').addEventListener('pointerleave', () => {
  signs.hover = null;
  awake = 1500;
});
$('view').addEventListener('click', (e) => {
  const at = under(e as PointerEvent);
  signs.selected = at === signs.selected ? null : at;
  awake = 1500;
  write();
});
// The same by the keyboard: the arrows go from place to place, Enter selects.
$('view').addEventListener('keydown', (e) => {
  const places = [...(data.maps[onMap] as MapData).map.nodes]
    .filter((n) => {
      const at = stage.place(n.x, n.y);
      return at.x > 0 && at.y > 0 && at.x < stage.app.screen.width && at.y < stage.app.screen.height;
    })
    .sort((a, b) => a.x - b.x);
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (step !== undefined) signs.hover = places[(places.findIndex((n) => n.id === signs.hover) + step + places.length) % places.length]?.id ?? null;
  else if (e.key === 'Enter') signs.selected = signs.selected === signs.hover ? null : signs.hover;
  else if (e.key === 'Escape') signs.selected = signs.hover = null;
  else return;
  e.preventDefault();
  awake = 1500;
  write();
});
const held = (down: boolean) => (e: KeyboardEvent) => {
  if (e.key.toLowerCase() !== KEY || e.ctrlKey || e.metaKey || e.altKey) return;
  signs.key = down;
  awake = 1500;
};
window.addEventListener('keydown', held(true));
window.addEventListener('keyup', held(false));
window.addEventListener('blur', () => {
  signs.key = false;
  awake = 1500;
});

let last = 0;
let stopped = false;
void run(async () => {
  await Promise.all(["700 15px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, $('host'));
  for (const [k, v] of Object.entries(data.films)) {
    const { map } = data.maps[k.split('.')[0] as string] as MapData;
    const film = await loadFilm(v);
    const timeline = new Timeline(film, new StoryTeller(map, film.snaps, film.events).tell());
    reels[k] = { raw: { ...film, drawn: film.snaps }, film: gate(film, timeline), still: gate(film, timeline, true), timeline };
  }
  read();
});
update();
void busy.then(() => {
  const step = (at: number): void => {
    const ms = Math.min(100, at - last);
    last = at;
    if (stopped) return;
    if (playing || awake > 0) {
      awake -= ms;
      if (playing) {
        stage.seek(Math.min(moment().to, stage.tick + ms / 100));
        if (stage.tick >= moment().to) {
          playing = false;
          mark();
          write();
        }
      }
      frame(ms);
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

/** For the scripts that take the frames and measure. */
Object.assign(globalThis, {
  mockup: {
    st: stage,
    reels,
    state,
    signs,
    here,
    marksNow,
    data,
    MOMENTS,
    idle: () => busy,
    update,
    turn,
    frame,
    hold: (on: boolean) => {
      stopped = on;
      playing = false;
    },
  },
});
