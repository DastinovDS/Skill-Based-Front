/** The page of the mockup: one large view of the client's renderer, the variants as buttons. */
import { mount, unmount } from 'svelte';
import ChargeTip from '@client/hud/ChargeTip.svelte';
import { tipPlacement } from '@client/hud/tipPlace.ts';
import { setReducedMotion } from '@client/render/motion.ts';
import type { PickHit } from '@client/render/interaction.ts';
import { loadFilm, Stage, type Film, type PageData } from './engine.ts';
import type { VariantId } from './look.ts';

const VARIANTS: readonly { id: VariantId; name: string; line: string }[] = [
  { id: 'T0', name: 'Today', line: 'A plate over the city with a leader; the store row stays; the enemy’s plan is dark.' },
  { id: 'A', name: 'Battle ring', line: 'One cell per unit round the city: yours on the left, the enemy’s on the right. The two marks count the charges.' },
  { id: 'B', name: 'Face to face', line: 'The two helmets grow while they fight. Each has a belt with its charges.' },
  { id: 'C', name: 'Under the name', line: 'Both sides on a small plate under the city’s name.' },
  { id: 'D', name: 'Tug', line: 'The shots each side has left, as in the VP bar at the top.' },
  { id: 'E', name: 'Focus', line: 'One fight is open: the one you point at. The others are two numbers.' },
];

interface Case {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly tick: number;
  /** The place the Point and Select buttons act on. */
  readonly node: number;
  /** The crop of the sheets round it, css px at the normal zoom. */
  readonly crop: { readonly x: number; readonly y: number };
}

const CASES: Readonly<Record<string, Case>> = {
  city: { name: 'One city', x: 816, y: 880, tick: 88, node: 18, crop: { x: 816, y: 868 } },
  front: { name: 'Dense front', x: 780, y: 350, tick: 62, node: 16, crop: { x: 745, y: 292 } },
  capital: { name: 'Capital', x: 250, y: 600, tick: 75, node: 0, crop: { x: 230, y: 590 } },
  road: { name: 'Road and province', x: 580, y: 700, tick: 40, node: 13, crop: { x: 570, y: 690 } },
};
const ZOOMS: Readonly<Record<string, number>> = { near: 1.7, normal: 1, far: 0.6 };
/** The order of the variants in the blind test: not the order of the buttons. */
const BLIND: readonly VariantId[] = ['C', 'T0', 'E', 'A', 'D', 'B'];

const state = { v: 'A' as VariantId, c: 'city', z: 'normal', t: 88, grey: false, still: false, point: false, select: false, sheet: '', more: false };
type Flag = 'grey' | 'still' | 'point' | 'select';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const data = JSON.parse($('data').textContent ?? '') as PageData;
const stage = new Stage(data);
const films: Record<string, Film> = {};
let playing = false;
let busy: Promise<void> = Promise.resolve();

// --- The state in the address ---------------------------------------------------------------------

function read(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const v = q.get('v');
  const c = q.get('case');
  const z = q.get('zoom');
  const t = q.get('t');
  if (VARIANTS.some((x) => x.id === v)) state.v = v as VariantId;
  if (c !== null && c in CASES) {
    state.c = c;
    state.t = (CASES[c] as Case).tick;
  }
  if (z !== null && z in ZOOMS) state.z = z;
  if (t !== null && Number.isFinite(Number(t))) state.t = Number(t);
  for (const flag of ['grey', 'still', 'point', 'select'] as const) state[flag] = q.has(flag);
  const sheet = q.get('sheet');
  state.sheet = sheet === 'all' || sheet === 'blind' ? sheet : '';
  state.more = q.has('more') || state.grey || state.still || state.point || state.select || state.sheet !== '' || !['city', 'front'].includes(state.c);
}

function write(): void {
  const q = [`v=${state.v}`, `case=${state.c}`, `zoom=${state.z}`, `t=${String(Math.round(stage.tick))}`];
  for (const flag of ['grey', 'still', 'point', 'select'] as const) if (state[flag]) q.push(flag);
  if (state.sheet !== '') q.push(`sheet=${state.sheet}`);
  if (state.more) q.push('more');
  history.replaceState(null, '', `#${q.join('&')}`);
}

// --- The card of the client under the pointer ------------------------------------------------------

let card: { box: HTMLElement; app: Record<string, unknown>; key: string } | null = null;

function closeCard(): void {
  if (card === null) return;
  void unmount(card.app);
  card.box.remove();
  card = null;
}

/** The unit card (57u) of the own units in the hovered city, kept clear of it as in a match. */
function showCard(): void {
  const node = stage.hovered?.node ?? null;
  const groups = (stage.frame?.base.view.groups ?? []).filter((g) => g.location.kind === 'node' && g.location.node === node);
  const at = node === null ? null : stage.anchor(node);
  if (at === null || groups.length === 0) {
    closeCard();
    return;
  }
  const units = groups.reduce((n, g) => n + g.units, 0);
  const charged = groups.reduce((n, g) => n + g.charged, 0);
  const key = `${String(node)}:${String(units)}:${String(charged)}`;
  if (card?.key !== key) {
    closeCard();
    const box = document.createElement('div');
    box.className = 'tip';
    $('host').append(box);
    card = { box, key, app: mount(ChargeTip, { target: box, props: { units, charged } }) };
  }
  const { box } = card as { box: HTMLElement };
  const host = $('host').getBoundingClientRect();
  const spot = tipPlacement(
    { x: at.x - host.x, y: at.y - host.y },
    { width: box.offsetWidth, height: box.offsetHeight },
    { width: host.width, height: host.height },
    { x: at.x - host.x, y: at.y - host.y, r: at.reach ?? at.r },
  );
  box.style.left = `${String(spot.left)}px`;
  box.style.top = `${String(spot.top)}px`;
}

function pointAt(node: number | null): void {
  const group = (stage.frame?.base.view.groups ?? []).find((g) => g.location.kind === 'node' && g.location.node === node);
  stage.hovered = node === null ? null : { node, group: group?.id ?? null };
}

const nodeOf = (hit: PickHit | null): number | null =>
  hit === null || hit.kind === 'edge' ? null : hit.kind === 'node' ? hit.id : (hit.node ?? null);
stage.onhover = (hit) => {
  if (!state.point) pointAt(nodeOf(hit));
};
stage.onpick = (hit) => {
  const node = nodeOf(hit);
  stage.selected = node === stage.selected ? null : node;
};

// --- The view ---------------------------------------------------------------------------------------

/** Runs one after another: a change of the variant builds the scene again. */
function run(task: () => Promise<void>): Promise<void> {
  busy = busy.then(task).catch((error: unknown) => {
    console.error(error);
  });
  return busy;
}

async function load(v: VariantId, c: string, t: number): Promise<void> {
  const film = films[c] as Film;
  stage.tick = 0;
  await stage.show(film, v);
  await stage.jump(Math.min(t, film.snaps.length - 1));
}

function aim(): void {
  const at = CASES[state.c] as Case;
  stage.look(at.x, at.y, ZOOMS[state.z] as number);
}

function mark(): void {
  const press = (attr: string, value: string): void => {
    for (const b of document.querySelectorAll(`[data-${attr}]`))
      b.setAttribute('aria-pressed', String(b.getAttribute(`data-${attr}`) === value));
  };
  press('v', state.v);
  press('case', state.c);
  press('zoom', state.z);
  press('sheet', state.sheet);
  for (const flag of ['grey', 'still', 'point', 'select'] as const)
    document.querySelector(`[data-flag="${flag}"]`)?.setAttribute('aria-pressed', String(state[flag]));
  $('more').setAttribute('aria-expanded', String(state.more));
  $('extra').hidden = !state.more;
  $('play').textContent = playing ? 'Pause' : 'Play';
  $('cap').textContent = VARIANTS.find((x) => x.id === state.v)?.line ?? '';
  $('cap').hidden = state.sheet !== '';
  $('host').hidden = state.sheet !== '';
  $('time').hidden = state.sheet !== '';
  $('sheet').hidden = state.sheet === '';
  document.documentElement.classList.toggle('grey', state.grey);
  $('view').setAttribute(
    'aria-label',
    `${(CASES[state.c] as Case).name}, ${VARIANTS.find((x) => x.id === state.v)?.name ?? ''}`,
  );
}

function flags(): void {
  setReducedMotion(state.still ? true : null);
  const node = (CASES[state.c] as Case).node;
  pointAt(state.point ? node : null);
  stage.selected = state.select ? node : null;
}

async function refresh(): Promise<void> {
  mark();
  await load(state.v, state.c, state.t);
  flags();
  aim();
  stage.settle();
  $<HTMLInputElement>('scrub').max = String(stage.length);
  write();
}

// --- The sheets: stills of every variant ------------------------------------------------------------

const TILE = { w: 600, h: 440 };

async function still(v: VariantId, c: string, zoom: number, t: number): Promise<HTMLCanvasElement> {
  const at = CASES[c] as Case;
  await load(v, c, t);
  pointAt(null);
  stage.selected = null;
  stage.look(at.crop.x, at.crop.y, zoom);
  stage.settle();
  const view = $<HTMLCanvasElement>('view');
  const dpr = view.width / stage.app.screen.width;
  const out = document.createElement('canvas');
  out.width = TILE.w * dpr;
  out.height = TILE.h * dpr;
  const spot = stage.place(at.crop.x, at.crop.y);
  const left = Math.max(0, Math.min(view.width - out.width, spot.x * dpr - out.width / 2));
  const top = Math.max(0, Math.min(view.height - out.height, spot.y * dpr - out.height / 2));
  out.getContext('2d')?.drawImage(view, left, top, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

async function sheet(): Promise<void> {
  mark();
  const box = $('tiles');
  box.replaceChildren();
  const blind = state.sheet === 'blind';
  $('answers').hidden = !blind;
  $('questions').hidden = !blind;
  $('key').hidden = true;
  $('answers').setAttribute('aria-pressed', 'false');
  // The stage draws at its full size while its box is out of the page.
  $('host').hidden = false;
  $('host').classList.add('away');
  const order = blind ? BLIND : VARIANTS.map((x) => x.id);
  for (const [i, v] of order.entries()) {
    const name = VARIANTS.find((x) => x.id === v)?.name ?? '';
    const figure = document.createElement('figure');
    const picture = await still(v, state.c, blind ? 1 : (ZOOMS[state.z] as number), state.t);
    picture.setAttribute('role', 'img');
    picture.setAttribute('aria-label', blind ? `Picture ${String(i + 1)}` : name);
    const label = document.createElement('figcaption');
    label.textContent = blind ? String(i + 1) : name;
    label.dataset.name = name;
    figure.append(picture, label);
    box.append(figure);
  }
  $('host').classList.remove('away');
  $('key').textContent = answers();
  mark();
  write();
}

/** The true answers of the blind test, from the recorded state itself. */
function answers(): string {
  const view = (films[state.c] as Film).snaps[Math.round(state.t)]?.view;
  if (view === undefined) return '';
  const name = (id: number | null): string => (id === null ? '' : (data.map.nodes[id]?.name ?? ''));
  const fights = view.fights.map((f) => {
    const place = f.node !== null ? name(f.node) : `the road ${data.map.edges[f.edge ?? 0] ? `${name(data.map.edges[f.edge ?? 0]?.a ?? null)} to ${name(data.map.edges[f.edge ?? 0]?.b ?? null)}` : ''}`;
    const mine = view.groups.filter((g) => f.groups.includes(g.id));
    const units = mine.reduce((n, g) => n + g.units, 0);
    const charged = mine.reduce((n, g) => n + g.charged, 0);
    return `${place}: you ${String(units)} units, ${String(charged)} charged; enemy ${String(f.enemy_units)} units, ${String(f.enemy_charged)} charged.`;
  });
  const plans = view.intents.filter((i) => i.owner !== 0).map((i) => `${name(i.origin)} to ${name(i.target)}`);
  return [...fights, plans.length === 0 ? 'No enemy plan.' : `Enemy plan: ${plans.join(', ')}.`].join(' ');
}

const update = (): void => {
  void run(() => (state.sheet === '' ? refresh() : sheet()));
};

// --- The controls -------------------------------------------------------------------------------------

function chip(label: string, attr: string, value: string, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = `chip ${cls}`;
  b.type = 'button';
  b.setAttribute(`data-${attr}`, value);
  b.setAttribute('aria-pressed', 'false');
  b.textContent = label;
  return b;
}

for (const v of VARIANTS) {
  const b = chip(v.id === 'T0' ? v.name : `${v.id} ${v.name}`, 'v', v.id, v.id === 'T0' ? 'ref' : '');
  b.onclick = () => {
    state.t = stage.tick;
    state.v = v.id;
    state.sheet = '';
    update();
  };
  $('vars').append(b);
}
for (const [id, c] of Object.entries(CASES)) {
  const b = chip(c.name, 'case', id);
  b.onclick = () => {
    state.c = id;
    state.t = c.tick;
    update();
  };
  $(id === 'city' || id === 'front' ? 'cases' : 'morecases').append(b);
}
for (const z of Object.keys(ZOOMS)) {
  const b = chip(z.charAt(0).toUpperCase() + z.slice(1), 'zoom', z);
  b.onclick = () => {
    state.z = z;
    if (state.sheet !== '') {
      update();
      return;
    }
    aim();
    stage.settle();
    mark();
    write();
  };
  $('zooms').append(b);
}
const FLAGS: readonly [Flag, string][] = [
  ['point', 'Point at the city'],
  ['select', 'Select the city'],
  ['grey', 'Grey'],
  ['still', 'Reduced motion'],
];
for (const [flag, label] of FLAGS) {
  const b = chip(label, 'flag', flag);
  b.onclick = () => {
    state[flag] = !state[flag];
    flags();
    mark();
    write();
  };
  $('flags').append(b);
}
for (const [id, label] of [
  ['all', 'All six'],
  ['blind', 'Blind test'],
] as const) {
  const b = chip(label, 'sheet', id);
  b.onclick = () => {
    if (state.sheet === '') state.t = stage.tick;
    state.sheet = state.sheet === id ? '' : id;
    playing = false;
    update();
  };
  $('sheets').append(b);
}
$('more').onclick = () => {
  state.more = !state.more;
  mark();
  write();
};
$('play').onclick = () => {
  playing = !playing;
  if (playing && stage.tick >= stage.length) void run(() => stage.jump(0));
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
    flags();
    aimKeep();
    mark();
    write();
  });
};
/** A scene built again starts from the camera the page asked for last. */
function aimKeep(): void {
  if (stage.rebuilt) aim();
}
$('answers').onclick = () => {
  const show = $('key').hidden;
  $('key').hidden = !show;
  $('answers').setAttribute('aria-pressed', String(show));
  $('tiles')
    .querySelectorAll('figcaption')
    .forEach((label, i) => {
      label.textContent = show ? `${String(i + 1)} ${label.dataset.name ?? ''}` : String(i + 1);
    });
};

let last = 0;
let quiet = false;
void run(async () => {
  await Promise.all(["700 12px 'EB Garamond'", "600 12px 'EB Garamond'"].map((f) => document.fonts.load(f)));
  await stage.init($('view') as HTMLCanvasElement, $('host'));
  for (const [k, v] of Object.entries(data.cases)) films[k] = await loadFilm(v);
  read();
});
update();
void busy.then(() => {
  const step = (now: number): void => {
    const ms = Math.min(100, now - last);
    last = now;
    if (state.sheet === '' && !quiet) {
      if (playing) {
        stage.seek(stage.tick + ms / 100);
        if (stage.tick >= stage.length) {
          playing = false;
          mark();
        }
      }
      stage.draw(ms);
      showCard();
      scrub.value = String(Math.round(stage.tick));
      scrub.setAttribute('aria-valuetext', `${(stage.tick / 10).toFixed(1)} s`);
      $('clock').textContent = `${(stage.tick / 10).toFixed(1)} s`;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
});
window.addEventListener('hashchange', () => {
  read();
  update();
});

/** For the scripts that take the frames. */
Object.assign(globalThis, {
  mockup: {
    stage,
    films,
    ready: busy,
    idle: () => busy,
    hold: (on: boolean) => {
      quiet = on;
    },
    load,
    still,
    card: showCard,
  },
});
