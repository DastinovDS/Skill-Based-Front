import { mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { film } from '../dev/films.ts';
import { BUNDLED_MAPS } from '../map/bundledMaps.ts';
import { CityThreats } from '../match/cityThreats.ts';
import EdgeSigns from './EdgeSigns.svelte';
import source from './EdgeSigns.svelte?raw';

// A recorded match on the screen: `edge_flood`, five cities to the right (`edge_many`).

const map = BUNDLED_MAPS.find((m) => m.meta.name === 'ridge');
if (map === undefined) throw new Error('no map ridge');
const reel = film('edge_flood');
const name = (node: number): string => map.nodes[node]?.name ?? '';

const rect = (x: number, y: number, width: number, height: number): DOMRect =>
  ({ left: x, top: y, right: x + width, bottom: y + height, x, y, width, height }) as DOMRect;

describe('EdgeSigns', () => {
  let mounted: Record<string, unknown> | undefined;
  let threats: CityThreats;
  let band: [number, number, number, number][];
  let shown: number[];
  /** The camera, world units, and its screen on the page. */
  let eye: { x: number; y: number };
  let reads: number;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('edge-signs')) return rect(0, 0, 1280, 800);
      if (this.classList.contains('strip')) return rect(1180, 180, 100, 60);
      return rect(0, 0, 0, 0);
    });
    threats = new CityThreats(0, map, 10);
    shown = [];
    band = [];
    eye = { x: 700, y: 500 };
    reads = 0;
    mounted = mount(EdgeSigns, {
      target: document.body,
      props: {
        threats,
        top: 50,
        names: name,
        alarm: () => false,
        onshow: (node: number) => shown.push(node),
        anchors: {
          node: (id: number) => {
            reads++;
            const at = map.nodes[id];
            return at === undefined
              ? null
              : { x: at.x - eye.x + 640, y: at.y - eye.y + 425, r: 20 };
          },
          group: () => null,
          capital: () => band,
        },
      },
    });
  });

  afterEach(async () => {
    if (mounted !== undefined) await unmount(mounted);
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const play = (from: number, to: number): void => {
    for (let tick = from; tick <= to; tick++) {
      threats.onSnapshot(reel.snapshot(tick));
      vi.advanceTimersByTime(100);
    }
  };
  const says = (): (string | null)[] =>
    [...document.querySelectorAll('.edge-sign:not([aria-hidden])')].map((b) =>
      b.getAttribute('aria-label'),
    );

  it('names every city of a pile, the top one first', () => {
    play(reel.first, 2620);
    // ui-style 94: a fight before a plan; three signs on a side, a further city joins the nearest.
    expect(says()).toEqual([
      'Cordon: a fight',
      'Acres: the enemy is coming. Behind it Thicket: the enemy is coming',
      'Firdale: a fight. Behind it Hamlet: the enemy is coming',
    ]);
  });

  it('a click takes the camera to the city on top', () => {
    play(reel.first, 2411);
    expect(says()).toEqual(['Cordon: the enemy is coming']);
    document.querySelector<HTMLButtonElement>('.edge-sign')?.click();
    expect(shown.map(name)).toEqual(['Cordon']);
  });

  it('a city that comes into view has no sign, one that leaves it has one again', () => {
    play(reel.first, 2411);
    eye = { x: 1500, y: 600 };
    vi.advanceTimersByTime(400);
    expect(document.querySelectorAll('.edge-sign')).toHaveLength(0);
    eye = { x: 700, y: 500 };
    vi.advanceTimersByTime(100);
    expect(says()).toEqual(['Cordon: the enemy is coming']);
  });

  it('keeps off the band of the own capital in danger (#1089)', () => {
    play(reel.first, 2461);
    const places = (): number[][] =>
      [...document.querySelectorAll<HTMLElement>('.edge-sign')].map((b) =>
        (b.style.transform.match(/-?[\d.]+(?=px)/g) ?? []).map(Number),
      );
    const [[x = 0, y = 0] = []] = places();
    band = [[x - 20, y - 60, x + 20, y + 60]];
    vi.advanceTimersByTime(1000);
    expect(places().length).toBeGreaterThan(1);
    for (const [px = 0, py = 0] of places())
      expect(Math.abs(px - x) < 40 && Math.abs(py - y) < 80).toBe(false);
  });

  it('keeps off a strip of the alerts that comes', () => {
    play(reel.first, 2461);
    const strip = document.createElement('div');
    strip.className = 'strip';
    const alerts = document.createElement('div');
    alerts.className = 'alerts';
    alerts.append(strip);
    document.body.append(alerts);
    vi.advanceTimersByTime(600);
    const places = [...document.querySelectorAll<HTMLElement>('.edge-sign')].map((b) =>
      (b.style.transform.match(/-?[\d.]+(?=px)/g) ?? []).map(Number),
    );
    expect(places.length).toBeGreaterThan(1);
    for (const [x = 0, y = 0] of places) {
      if (x > 1160) expect(y < 180 - 20 || y > 240 + 20).toBe(true);
    }
  });

  it('does nothing while no own city is in danger', () => {
    vi.advanceTimersByTime(500);
    reads = 0;
    vi.advanceTimersByTime(1000);
    expect(reads).toBe(0);
    play(reel.first, 2411);
    expect(reads).toBeGreaterThan(0);
    // The danger is over: the sign goes, the loop stops.
    play(reel.last, reel.last);
    vi.advanceTimersByTime(500);
    reads = 0;
    vi.advanceTimersByTime(1000);
    expect(reads).toBe(0);
    expect(document.querySelectorAll('.edge-sign')).toHaveLength(0);
  });
});

it('every piece of the interface the signs keep off is there under its class', () => {
  const files = import.meta.glob<string>(['./*.svelte', '../app/*.svelte'], {
    eager: true,
    import: 'default',
    query: '?raw',
  });
  const others = Object.entries(files)
    .filter(([file]) => !file.endsWith('/EdgeSigns.svelte'))
    .map(([, text]) => text)
    .join('\n');
  const list = /const INTERFACE = \[([^\]]*(?:\[[^\]]*\][^\]]*)*)\]\.join/.exec(source)?.[1] ?? '';
  const classes = new Set([...list.matchAll(/\.([a-z-]+)/g)].map((m) => m[1] ?? ''));
  expect(classes.size).toBeGreaterThan(8);
  for (const c of classes)
    expect(others, c).toMatch(new RegExp(`class="[^"]*\\b${c}\\b|class:${c}\\b`));
});
