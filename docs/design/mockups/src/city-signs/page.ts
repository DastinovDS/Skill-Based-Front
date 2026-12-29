/** The page of the mockup: one large view of the client's renderer; the looks and the two settings as buttons. */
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
import { SETTINGS, signs } from './signs.ts';
import { MOMENTS, type Moment } from './states.ts';

const LOOKS: readonly { id: PlaceId; name: string; text: string }[] = [
  { id: 'now', name: 'Today', text: 'The client as it is.' },
  { id: 'E', name: 'E Count, ring', text: 'Round 1: the places round the city, and the same in figures beside them.' },
  { id: 'C', name: 'C Bar', text: 'Round 1: no figures, the places are a straight bar under the city.' },
  { id: 'G', name: 'G Foot', text: 'The whole count stands at the foot of the city, the helmet above it has no number.' },
  { id: 'F', name: 'F Slash', text: 'The helmet says how many stand there, the edge goes on with how many it holds.' },
  { id: 'H', name: 'H Room', text: 'Only the room left is written, beside an open helmet.' },
];
/** What the player does now: the strokes the client draws round a place for it. */
const DOES = [
  { id: 'none', name: 'Nothing' },
  { id: 'selected', name: 'City selected' },
  { id: 'targets', name: 'Where a group can go' },
] as const;
type DoesId = (typeof DOES)[number]['id'];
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
}

const state = {
  look: 'G' as PlaceId,
  m: 'busy',
  z: 'normal',
  c: 'lapis' as PlayerColour,
  does: 'none' as DoesId,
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
/** The places a group in the city in the middle of the moment could go to: the ones two roads away need a split. */
let targets: { readonly of: string; readonly reach: number[]; readonly split: number[] } = { of: '', reach: [], split: [] };
function targetsNow(): typeof targets {
  const m = moment();
  if (targets.of === m.id) return targets;
  const { nodes, edges } = (data.maps[mapOf(m)] as MapData).map;
  const from = [...nodes].sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0]?.id ?? 0;
  const next = (ids: readonly number[]): number[] => edges.flatMap((e) => (ids.includes(e.a) ? [e.b] : ids.includes(e.b) ? [e.a] : []));
  const near = [...new Set(next([from]))];
  const far = [...new Set(next(near))].filter((id) => id !== from && !near.includes(id));
  targets = { of: m.id, reach: near, split: far };
  return targets;
}
// The client's own strokes and light: the selected place, the one under the pointer, the ones in reach.
let shown = { key: '', value: quiet };
inner.interaction = () =>
  ({
    overlay: () => {
      const key = `${state.does}:${state.m}:${String(signs.selected)}:${String(signs.hover)}`;
      if (key !== shown.key) {
        const { reach, split } = state.does === 'targets' ? targetsNow() : { reach: [], split: [] };
        shown = {
          key,
          value: {
            ...quiet,
            reach,
            split,
            selection: signs.selected === null ? null : { kind: 'node', id: signs.selected },
            hover: signs.hover === null ? null : { node: signs.hover, group: null },
          },
        };
        here.marked = new Set([...reach, ...split, ...(signs.selected === null ? [] : [signs.selected])]);
      }
      return shown.value;
    },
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
const today = (): boolean => state.look === 'now';
const zoomNow = (): number => ZOOMS[state.z] as number;

const canvas = document.createElement('canvas').getContext('2d');
const nameSize: NameSize = (text) => {
  if (canvas === null) return { width: 60, height: 18 };
  canvas.font = `${CAPTION.city.weight} ${String(CAPTION.city.fontSize)}px system-ui, sans-serif`;
  return { width: canvas.measureText(text).width + CAPTION.strokePx, height: 18 };
};

/** Hands the choice to the views; nothing is built again. */
function hand(): void {
  here.today = today();
  here.look = state.look;
  signs.active = !today();
  signs.still = state.still;
}

/** The city in the middle of the moment. */
function middle(): number | null {
  const m = moment();
  const { nodes } = (data.maps[mapOf(m)] as MapData).map;
  return [...nodes].filter((n) => n.kind !== 'province').sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0]?.id ?? null;
}

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const m = MOMENTS.find((x) => x.id === q.get('at'));
  const z = q.get('zoom');
  const t = q.get('t');
  state.look = LOOKS.find((x) => x.id === q.get('look'))?.id ?? 'G';
  state.c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour')) ?? 'lapis';
  state.does = DOES.find((x) => x.id === q.get('does'))?.id ?? 'none';
  for (const { id } of SETTINGS) signs.on[id] = !(q.get('off') ?? '').split(',').includes(id);
  if (m !== undefined) state.m = m.id;
  state.z = z !== null && z in ZOOMS ? z : state.m === 'map' ? 'fit' : 'normal';
  state.t = t !== null && t !== '' && Number.isFinite(Number(t)) ? Number(t) : moment().still;
  signs.selected = q.has('selected') ? Number(q.get('selected')) : state.does === 'selected' ? middle() : null;
  signs.hover = q.has('hover') ? Number(q.get('hover')) : null;
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.more = q.has('more') || state.grey || state.still || state.does !== 'none';
}

function write(): void {
  const q = [`look=${state.look}`, `at=${state.m}`, `zoom=${state.z}`, `t=${String(Math.round(stage.tick))}`];
  if (state.c !== 'lapis') q.push(`colour=${state.c}`);
  if (state.does !== 'none') q.push(`does=${state.does}`);
  const off = SETTINGS.filter((x) => !signs.on[x.id]).map((x) => x.id);
  if (off.length > 0) q.push(`off=${off.join(',')}`);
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
  signs.setMap(map.nodes.length);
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
  press('look', state.look);
  press('at', state.m);
  press('zoom', state.z);
  press('colour', state.c);
  press('does', state.does);
  for (const { id } of SETTINGS) {
    const b = document.querySelector<HTMLButtonElement>(`[data-setting="${id}"]`);
    b?.setAttribute('aria-pressed', String(today() || signs.on[id]));
    if (b !== null) b.disabled = today();
  }
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('play').textContent = playing ? 'Pause' : 'Play';
  const now = LOOKS.find((x) => x.id === state.look);
  $('cap').textContent = `${now?.text ?? ''}${today() || SETTINGS.every((x) => signs.on[x.id]) ? '' : ' Point at a city for what is off.'}`;
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${moment().name}, ${now?.name ?? ''}. The arrow keys go from place to place, Enter selects.`);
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

for (const l of LOOKS)
  button(l.name, 'look', l.id, 'looks', () => {
    keep();
    const before = today();
    state.look = l.id;
    if (before !== today()) update();
    else turn();
  }, l.text);
for (const x of SETTINGS)
  button(x.name, 'setting', x.id, 'settings', () => {
    signs.on[x.id] = !signs.on[x.id];
    turn();
  });
for (const m of MOMENTS)
  button(m.name, 'at', m.id, 'moments', () => {
    const wide = m.id === 'map' || state.m === 'map';
    state.m = m.id;
    state.t = m.still;
    if (wide) state.z = m.id === 'map' ? 'fit' : 'normal';
    signs.selected = state.does === 'selected' ? middle() : null;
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
for (const d of DOES)
  button(d.name, 'does', d.id, 'does', () => {
    state.does = d.id;
    signs.selected = d.id === 'selected' ? middle() : null;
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
