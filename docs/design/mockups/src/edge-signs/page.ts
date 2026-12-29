/** The page of the mockup: one large view of the client's renderer, the forms of the signs as buttons, their key above it. */
import { setReducedMotion } from '@client/render/motion.ts';
import type { GeoFile } from '@client/map/geography.ts';
import type { MapFile, PlayerColour } from '@client/protocol.gen.ts';
import { CAPTION } from '@client/render/nameLayout.ts';
import { territoryOf } from '@client/render/territory.ts';
import { CONTRAST_COLOUR, easeTravel, PLAYER_COLOUR_IDS, PLAYER_COLOURS } from '@client/theme/tokens.ts';
import { cap, screenNow, type SignId } from '../capital-danger/cap.ts';
import { Danger } from '../capital-danger/danger.ts';
import { Land } from '../capital-danger/land.ts';
import { EDGE } from '../capital-danger/looks.ts';
import type { Rect } from '../capital-danger/track.ts';
import { here } from '../city-signs/now.ts';
import { signs as citySigns } from '../city-signs/signs.ts';
import { loadFilm, Stage, type Film, type PageData } from '../fight-line-up/engine.ts';
import { LINE_ZOOM, look } from '../fight-line-up/look.ts';
import { StoryTeller } from '../fight-line-up/story.ts';
import { now } from '../recruit-at-city/now.ts';
import { findSeats, type NameSize } from '../recruit-at-city/seats.ts';
import { footprint } from '../recruit-at-city/stackView.ts';
import { gate, Timeline } from '../recruit-at-city/timeline.ts';
import { EdgeSigns } from './edge.ts';
import { draw, helmet, REACH, type FormId, type Look } from './signs.ts';
import { MOMENTS, type Moment } from './states.ts';
import { Threats } from './threats.ts';

const FORMS: readonly { id: FormId; name: string }[] = [
  { id: 'P', name: 'First proposal' },
  { id: '1', name: '1 Pin' },
  { id: '2', name: '2 Tab' },
  { id: '3', name: '3 Inset' },
  { id: '4', name: '4 Rule' },
];
const CAPITALS: readonly { id: SignId; name: string }[] = [
  { id: '1', name: 'Neatline' },
  { id: '4', name: 'Swelled line' },
];
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, fit: 0.6 };
/** The scale of the map in the inset. */
const SHEET = 0.42;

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
  readonly threats: Threats;
}

const state = { f: '1' as FormId, m: 'war', z: 'normal', c: 'lapis' as PlayerColour, k: '1' as SignId, t: 0, grey: false, still: false, phone: false, slow: false, more: false };
type Flag = 'grey' | 'still' | 'phone';
const FLAGS: readonly [Flag, string][] = [
  ['phone', 'Phone'],
  ['grey', 'Grey'],
  ['still', 'Less motion'],
];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as { maps: Record<string, MapData>; films: Record<string, string> };
const NAME = Object.keys(data.maps)[0] as string;
const { map, geo, background } = data.maps[NAME] as MapData;
const stage = new Stage({ ...(data.maps[NAME] as MapData), cases: {} } as PageData);
const svg = document.querySelector<SVGSVGElement>('#signs') as SVGSVGElement;
const reels: Record<string, Reel> = {};
/** The camera: the middle of the view, world units; a glide on its way. */
const cam = { x: 0, y: 0 };
let glide: { from: { x: number; y: number }; to: { x: number; y: number }; ms: number } | null = null;
let playing = false;
/** Paused, the view is drawn this many ms longer (what still fades settles), then the page rests. */
let awake = 0;
let busy: Promise<void> = Promise.resolve();

const moment = (): Moment => MOMENTS.find((m) => m.id === state.m) ?? (MOMENTS[0] as Moment);
const reel = (): Reel => reels[moment().film] as Reel;
const hex = (c: PlayerColour): string => `#${PLAYER_COLOURS[c].toString(16).padStart(6, '0')}`;
const nameOf = (node: number): string => map.nodes[node]?.name ?? '';

const canvas = document.createElement('canvas').getContext('2d');
const nameSize: NameSize = (text) => {
  if (canvas === null) return { width: 60, height: 18 };
  canvas.font = `${CAPTION.city.weight} ${String(CAPTION.city.fontSize)}px system-ui, sans-serif`;
  return { width: canvas.measureText(text).width + CAPTION.strokePx, height: 18 };
};

/** The own capital and its land. */
const home = map.nodes.findIndex((n) => n.capital_of === 0);
const land = ((): Land => {
  const { cells, edges } = territoryOf(map, geo);
  const at = map.nodes[home] as { x: number; y: number };
  const roads = map.edges.flatMap((e) => {
    const far = e.a === home ? map.nodes[e.b] : e.b === home ? map.nodes[e.a] : undefined;
    return far === undefined ? [] : [Math.atan2(far.y - at.y, far.x - at.x)];
  });
  return new Land(cells[home] ?? [], edges.filter((e) => e.cell === home), at, roads);
})();

/** Takes the camera to a place, as the client does. */
function goTo(node: number): void {
  const at = map.nodes[node];
  if (at === undefined) return;
  awake = 1500;
  if (state.still) {
    Object.assign(cam, { x: at.x, y: at.y });
    aim();
  } else glide = { from: { ...cam }, to: { x: at.x, y: at.y }, ms: 0 };
}
const edge = new EdgeSigns(svg, goTo, nameOf);

// --- The state in the address ------------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const num = (key: string): number | null => (q.get(key) !== null && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : null);
  state.f = FORMS.find((x) => x.id === q.get('form'))?.id ?? '2';
  state.m = MOMENTS.find((x) => x.id === q.get('at'))?.id ?? 'war';
  state.k = CAPITALS.find((x) => x.id === q.get('capital'))?.id ?? '1';
  state.c = PLAYER_COLOUR_IDS.find((x) => x === q.get('colour')) ?? 'lapis';
  const z = q.get('zoom');
  state.z = z !== null && z in ZOOMS ? z : 'normal';
  state.t = num('t') ?? moment().still;
  Object.assign(cam, { x: num('x') ?? moment().x, y: num('y') ?? moment().y });
  for (const [flag] of FLAGS) state[flag] = q.has(flag);
  state.slow = q.has('slow');
  state.more = q.has('more') || state.grey || state.still || state.phone || state.k !== '1' || state.c !== 'lapis';
}

function write(): void {
  const q = [`form=${state.f}`, `at=${state.m}`, `t=${String(Math.round(stage.tick))}`];
  if (state.z !== 'normal') q.push(`zoom=${state.z}`);
  if (state.c !== 'lapis') q.push(`colour=${state.c}`);
  if (state.k !== '1') q.push(`capital=${state.k}`);
  if (Math.round(cam.x) !== moment().x || Math.round(cam.y) !== moment().y) q.push(`x=${String(Math.round(cam.x))}`, `y=${String(Math.round(cam.y))}`);
  for (const [flag] of FLAGS) if (state[flag]) q.push(flag);
  if (state.slow) q.push('slow');
  if (state.more) q.push('more');
  history.replaceState(null, '', `#${q.join('&')}`);
}

// --- The view ------------------------------------------------------------------------------------------

/** Runs one after another: a change of the film or the colour builds the scene again. */
function run(task: () => Promise<void>): Promise<void> {
  busy = busy.then(task).catch((error: unknown) => {
    console.error(error);
  });
  return busy;
}

function aim(): void {
  awake = Math.max(awake, 1500);
  stage.look(cam.x, cam.y, ZOOMS[state.z] as number);
}

async function load(t: number): Promise<void> {
  const r = reel();
  const places = map.nodes.map((n) => ({ x: n.x, y: n.y, name: n.name, city: n.kind !== 'province' }));
  Object.assign(cap, { v: state.k, places, node: home, land, danger: r.danger, forced: null, still: state.still });
  // The cities of #1107, look G Foot, everything on.
  here.today = false;
  here.look = 'G';
  citySigns.active = true;
  citySigns.still = state.still;
  citySigns.setMap(map.nodes.length);
  now.v = 'A';
  look.colours = [state.c, CONTRAST_COLOUR[state.c]];
  now.map = map;
  now.timeline = r.timeline;
  now.view = (i) => r.raw.snaps[Math.min(r.raw.snaps.length - 1, Math.max(0, i))]?.view ?? null;
  now.seats = findSeats(map, footprint, nameSize);
  stage.tick = 0;
  await stage.show(state.still ? r.still : r.film, 'line', 'soft');
  aim();
  await stage.jump(t);
}

const place = (n: number): { x: number; y: number } => stage.place(map.nodes[n]?.x ?? 0, map.nodes[n]?.y ?? 0);
const viewNow = (): Film['snaps'][number]['view'] | null => {
  const { snaps } = reel().raw;
  return snaps[Math.min(snaps.length - 1, Math.max(0, Math.floor(stage.tick + 1e-6)))]?.view ?? null;
};
const boxOf = (id: string): Rect => {
  const [b, h] = [$(id).getBoundingClientRect(), $('host').getBoundingClientRect()];
  return { x0: b.left - h.left, y0: b.top - h.top, x1: b.right - h.left, y1: b.bottom - h.top };
};

/** The strip of the client: the first city a plan is aimed at, how many orders, how many more cities. */
let said = '';
function strip(): void {
  const plans = viewNow()?.intents.filter((x) => x.owner !== 0 && x.target !== null && viewNow()?.nodes[x.target]?.owner === 0) ?? [];
  const cities = [...new Set(plans.map((x) => x.target as number))].sort((a, b) => a - b);
  $('strip').hidden = cities.length === 0;
  if (cities.length === 0) return;
  const enemy = hex(CONTRAST_COLOUR[state.c]);
  const html = `<svg width="13" height="13" viewBox="-7 -7 14 14"><path d="M0 -6.5L6.5 0L0 6.5L-6.5 0Z" fill="#e6ab42"/><path d="M-.9 -3.6H.9L.6 .9H-.6ZM-.9 1.9H.9V3.6H-.9Z" fill="#16130f"/></svg><span>${nameOf(cities[0] as number)}</span><svg width="18" height="16" viewBox="-10 -8 20 17">${helmet('enemy', 0, 0, 17, enemy)}</svg><i>${String(plans.length)}</i>${cities.length > 1 ? `<i>+${String(cities.length - 1)}</i>` : ''}`;
  if (html !== said) $('strip').innerHTML = said = html;
}

/** The piece of the map round a city, for the inset: the ground, its roads. */
function ground(node: number, taken: boolean): string {
  const at = map.nodes[node] as { x: number; y: number };
  const view = viewNow();
  const roads = map.edges
    .filter((e) => e.a === node || e.b === node)
    .map((e) => {
      const far = map.nodes[e.a === node ? e.b : e.a] as { id: number; x: number; y: number };
      const mine = !taken && view?.nodes[far.id]?.owner === 0;
      return `<path d="M0 0L${((far.x - at.x) * SHEET).toFixed(1)} ${((far.y - at.y) * SHEET).toFixed(1)}" stroke="#060504" stroke-width="3"/><path d="M0 0L${((far.x - at.x) * SHEET).toFixed(1)} ${((far.y - at.y) * SHEET).toFixed(1)}" stroke="${mine ? hex(state.c) : '#ada38f'}" stroke-width="1.3"${mine ? '' : ' stroke-dasharray="3 2.4"'}/>`;
    })
    .join('');
  return `<g clip-path="url(#sheet)"><use href="#land" transform="scale(${String(SHEET)}) translate(${String(-at.x)} ${String(-at.y)})"/>${roads}</g>`;
}

function drawSigns(ms: number): void {
  const { width, height } = stage.app.screen;
  strip();
  const m = moment();
  const menu = $('menu');
  menu.hidden = m.menu === undefined;
  if (m.menu !== undefined) {
    const at = stage.place(m.menu.x, m.menu.y);
    Object.assign(menu.style, { left: `${String(at.x)}px`, top: `${String(at.y)}px` });
  }
  const boxes = [...(cap.band === null ? [] : [cap.band]), ...($('strip').hidden ? [] : [boxOf('strip')]), ...(menu.hidden ? [] : [boxOf('menu')])];
  const danger = reel().danger.at(stage.tick);
  const z = ZOOMS[state.z] as number;
  const soft = map.nodes.flatMap((n): Rect[] => {
    const at = place(n.id);
    const r = Math.max(17, (n.kind === 'province' ? 22 : 29) * z);
    const half = n.name.length * 4 + (n.kind === 'province' ? 0 : 24);
    const named = n.kind !== 'province' || z >= 0.8;
    return [{ x0: at.x - r, y0: at.y - r, x1: at.x + r, y1: at.y + r + 12 }, ...(named ? [{ x0: at.x - half, y0: at.y + r + 12, x1: at.x + half, y1: at.y + r + 34 }] : [])];
  });
  edge.update(
    {
      form: state.f,
      threats: reel().threats.at(stage.tick),
      tick: stage.tick,
      map,
      view: { x0: 0, y0: cap.top, x1: width, y1: height },
      busy: boxes,
      soft,
      place,
      own: hex(state.c),
      enemy: hex(CONTRAST_COLOUR[state.c]),
      still: state.still,
      alarm: danger.stage !== 'calm',
      ground,
    },
    ms,
  );
}

/** One frame. */
function frame(ms: number): void {
  if (glide !== null) {
    glide.ms += ms;
    const q = easeTravel(Math.min(1, glide.ms / 420));
    Object.assign(cam, { x: glide.from.x + (glide.to.x - glide.from.x) * q, y: glide.from.y + (glide.to.y - glide.from.y) * q });
    if (glide.ms >= 420) glide = null;
    aim();
    if (glide === null) write();
  }
  // The band of the capital takes at most half of a side.
  const { width, height } = stage.app.screen;
  const at = place(home);
  const side = at.x < 0 || at.x > width ? height - cap.top : width;
  (EDGE as { half: number }).half = Math.min(190, side / 4);
  citySigns.see(viewNow());
  citySigns.step(ms);
  stage.draw(ms);
  drawSigns(ms);
}

// --- The key ------------------------------------------------------------------------------------------

function key(): void {
  const base: Omit<Look, 'kind'> = { form: state.f, way: -0.5, held: true, side: 'right', out: 0, own: hex(state.c), enemy: hex(CONTRAST_COLOUR[state.c]), solid: 1, beat: 0 };
  const g = (l: Partial<Look> & Pick<Look, 'kind'>, node: number): string => draw({ ...base, solid: l.kind === 'plan' ? 0 : 1, ...(state.f === '3' ? { ground: ground(node, l.kind === 'taken') } : {}), ...l });
  const reach = REACH[state.f];
  const icon = (html: string): string => `<svg width="66" height="62" viewBox="-31 -31 66 62" aria-hidden="true">${html}</svg>`;
  const pile = [g({ kind: 'taken', behind: true }, 49), g({ kind: 'plan', behind: true }, 44), g({ kind: 'fight' }, 43)].map((x, i) => `<g transform="translate(${String((2 - i) * reach.edge * 0.1)} ${String((2 - i) * (reach.step + 2) - 12)}) scale(${String(0.8 + 0.1 * i)})">${x}</g>`).join('');
  const seal = `<circle r="25" fill="#060504"/><circle r="22" fill="none" stroke="#e6ab42" stroke-width="2"/><circle r="16.7" fill="${base.own}"/><path d="${[...Array(10).keys()].map((i) => `${i === 0 ? 'M' : 'L'}${(Math.sin((i * Math.PI) / 5) * (i % 2 === 0 ? 12.4 : 5.5)).toFixed(1)} ${(-Math.cos((i * Math.PI) / 5) * (i % 2 === 0 ? 12.4 : 5.5)).toFixed(1)}`).join('')}Z" fill="#0e0c09" stroke="#ece4d1"/>`;
  const rows: [string, string, string][] = [
    [icon(g({ kind: 'plan' }, 43)), 'They are coming', 'The enemy has planned an attack here. The arrow shows from where.'],
    [icon(g({ kind: 'plan', held: false }, 43)), 'Coming, and it is empty', 'None of your units stands there.'],
    [icon(g({ kind: 'fight' }, 43)), 'A fight', 'Your units and theirs, as long as it lasts.'],
    [icon(g({ kind: 'taken' }, 43)), 'Taken', 'Their flag is on your city. Shown for 6 s.'],
    [icon(pile), 'Several cities', 'One edge for each, up to three, the most urgent on top.'],
    [icon(seal), 'Your capital', 'Its own sign, larger and louder.'],
  ];
  $('key').innerHTML = rows.map(([i, t, s]) => `<li>${i}<span><b>${t}</b>${s}</span></li>`).join('');
}

function mark(): void {
  awake = Math.max(awake, 1500);
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('form', state.f);
  press('at', state.m);
  press('zoom', state.z);
  press('colour', state.c);
  press('capital', state.k);
  for (const [flag] of FLAGS) document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('slow').setAttribute('aria-pressed', String(state.slow));
  $('play').textContent = playing ? 'Pause' : 'Play';
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute('aria-label', `${moment().name}, ${FORMS.find((x) => x.id === state.f)?.name ?? ''}`);
  const scrub = $<HTMLInputElement>('scrub');
  scrub.min = String(moment().from);
  scrub.max = String(moment().to);
}

/** The window of the game: wide, or a phone. */
function size(): void {
  const bar = $<HTMLImageElement>('bar');
  $('host').classList.toggle('phone', state.phone);
  bar.src = (state.phone ? bar.dataset['phone'] : bar.dataset['wide']) ?? '';
  stage.app.resize();
}

async function refresh(): Promise<void> {
  mark();
  setReducedMotion(state.still ? true : null);
  size();
  await load(state.t);
  citySigns.see(viewNow());
  citySigns.step(0);
  stage.settle();
  key();
  edge.clear();
  frame(0);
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

for (const x of FORMS)
  button(x.name, 'form', x.id, 'forms', () => {
    state.f = x.id;
    key();
    edge.clear();
    drawSigns(0);
    mark();
    write();
  });
for (const m of MOMENTS)
  button(m.name, 'at', m.id, 'moments', () => {
    state.m = m.id;
    state.t = m.id === 'war' || m.id === 'menu' ? m.still : m.from;
    playing = m.id !== 'war' && m.id !== 'menu';
    glide = null;
    Object.assign(cam, { x: m.x, y: m.y });
    update();
  });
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
for (const c of CAPITALS)
  button(c.name, 'capital', c.id, 'capitals', () => {
    state.k = cap.v = c.id;
    mark();
    write();
  });
for (const [flag, label] of FLAGS)
  button(label, 'flag', flag, 'flags', () => {
    keep();
    state[flag] = !state[flag];
    if (flag !== 'grey') update();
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

// The map is dragged as in the client.
let drag: { x: number; y: number } | null = null;
$('view').addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY };
  glide = null;
  $('view').setPointerCapture(e.pointerId);
});
$('view').addEventListener('pointermove', (e) => {
  if (drag === null) return;
  const z = ZOOMS[state.z] as number;
  cam.x = Math.min(map.meta.width, Math.max(0, cam.x - (e.clientX - drag.x) / z));
  cam.y = Math.min(map.meta.height, Math.max(0, cam.y - (e.clientY - drag.y) / z));
  drag = { x: e.clientX, y: e.clientY };
  aim();
});
$('view').addEventListener('pointerup', () => {
  drag = null;
  write();
});
/** `Space`: the next fight in an own city, the capital first. */
let fightAt = -1;
window.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || e.target instanceof HTMLButtonElement) return;
  e.preventDefault();
  const fights = [
    ...(reel().danger.at(stage.tick).stage === 'fight' ? [home] : []),
    ...reel().threats.at(stage.tick).filter((t) => t.kind === 'fight').map((t) => t.node),
  ];
  if (fights.length === 0) return;
  fightAt = fights[(fights.indexOf(fightAt) + 1) % fights.length] as number;
  goTo(fightAt);
});

let last = 0;
let held = false;
void run(async () => {
  await Promise.all(["700 17px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  svg.innerHTML = `<defs><clipPath id="sheet"><path d="M-23 -19H23V19H-23Z"/></clipPath><image id="land" width="${String(map.meta.width)}" height="${String(map.meta.height)}" href="${background}"/></defs>`;
  await stage.init($('view') as HTMLCanvasElement, $('host'));
  screenNow.size = () => ({ w: stage.app.screen.width, h: stage.app.screen.height });
  for (const [k, v] of Object.entries(data.films)) {
    const film = await loadFilm(v);
    const timeline = new Timeline(film, new StoryTeller(map, film.snaps, film.events).tell());
    const raw = { ...film, drawn: film.snaps };
    reels[k] = { raw, film: gate(film, timeline), still: gate(film, timeline, true), timeline, danger: new Danger(film.snaps.map((s) => s.view), map, home), threats: new Threats(raw, map) };
  }
  read();
});
update();
void busy.then(() => {
  const step = (at: number): void => {
    const ms = Math.min(100, at - last);
    last = at;
    if (held) return;
    if (playing || awake > 0 || glide !== null) {
      awake -= ms;
      if (playing) {
        stage.seek(Math.min(moment().to, stage.tick + (ms / 100) * (state.slow ? 0.25 : 1)));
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

/** For the scripts that take the frames and check the numbers. */
Object.assign(globalThis, {
  mockup: {
    st: stage,
    reels,
    state,
    cam,
    cap,
    edge,
    map,
    MOMENTS,
    idle: () => busy,
    update,
    aim,
    frame,
    hold: (on: boolean) => {
      held = on;
      playing = false;
    },
  },
});
