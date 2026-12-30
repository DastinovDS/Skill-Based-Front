import { CanvasTextMetrics, Container } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import { film, type FilmName } from '../dev/films.ts';
import { interpolateFrame } from '../net/interpolate.ts';
import type { MapFile, SnapshotMsg } from '../protocol.gen.ts';
import { MAX_BAKED, SpriteCache, type BakedSprite } from './bake.ts';
import { cityRadius } from './cityLayout.ts';
import { LineTeller } from './lineTeller.ts';
import { RecruitTeller } from './recruitTeller.ts';
import { RecruitView } from './recruitView.ts';
import { RECRUIT, WARN, playerColours } from './style.ts';
import { fakeBaker } from './testSprites.ts';

const ridge = ridgeJson as unknown as MapFile;
const FAIR = 18;
const OAK = 16;

function stage(name: FilmName) {
  const f = film(name);
  const baker = fakeBaker();
  const cache = new SpriteCache(baker);
  const parent = new Container();
  const lines = new LineTeller(ridge, 0);
  const teller = new RecruitTeller();
  const colours = playerColours(0, null);
  const ground = {
    map: ridge,
    radiusOf: (id: number) => cityRadius(f.snapshot(f.first).view.nodes[id]?.capacity ?? 1),
    nameWidth: () => 60,
  };
  const view = new RecruitView(parent, ground, 0, cache, colours);
  let last: SnapshotMsg | null = null;
  const show = (tick: number, zoom = 1, still = false): void => {
    const whole = Math.floor(tick);
    if (last?.tick !== whole) last = f.snapshot(whole);
    const frame = interpolateFrame(last, f.snapshot(whole + 1), tick);
    const events = f.events.filter((e) => e.tick <= tick);
    lines.update(frame, events);
    teller.update(frame, events, lines.stories, lines.now, 30, 10, still);
    view.update(frame, teller.stacks, teller.made, zoom, still, { unit: 30, cost: 50 });
  };
  const run = (from: number, to: number): void => {
    for (let t = from; t <= to; t++) show(t);
  };
  /** The sprites seen in the stack of a city, by the start of their keys. */
  const seen = (id: number, key: string): BakedSprite[] => {
    const out: BakedSprite[] = [];
    const walk = (c: Container): void => {
      if (!c.visible) return;
      const spec = (c as BakedSprite).spec as { key: string } | null | undefined;
      if (spec?.key.startsWith(key) === true) out.push(c as BakedSprite);
      c.children.forEach(walk);
    };
    const root = parent.getChildByLabel(`recruit-${String(id)}`, true);
    if (root !== null) walk(root);
    return out;
  };
  return { baker, cache, parent, view, show, run, seen, colours, ground };
}

const count = (root: Container): number => root.children.reduce((n, c) => n + 1 + count(c), 0);

beforeEach(() => {
  vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
    (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
  );
});
afterEach(() => vi.restoreAllMocks());

describe('RecruitView (#1084, ui-style 87)', () => {
  it('draws one dotted helmet a queued unit, the parts of the first one on it', () => {
    const { run, seen, colours } = stage('recruit_quiet');
    run(2400, 2415);
    expect(seen(FAIR, 'recruit:dots')).toHaveLength(3);
    const [band] = seen(FAIR, 'recruit:band:ink');
    // The brim is under way: white, not the colour of the player.
    expect(band?.tint).toBe(RECRUIT.light);
    run(2416, 2424);
    // The brim lies in its place in the colour of the player, the lining is the white one now.
    expect(seen(FAIR, 'recruit:band:ink')[0]?.tint).toBe(colours[0]);
    expect(seen(FAIR, 'recruit:rim:ink')[0]?.tint).toBe(RECRUIT.light);
  });

  it('puts the amber helmet before the barrier when there is no room, the next one stays dotted', () => {
    const { run, seen } = stage('recruit_quiet');
    run(2400, 2560);
    const id = film('recruit_quiet')
      .snapshot(2560)
      .view.nodes.find((n) => n.recruit_waiting === true)?.id;
    if (id === undefined) throw new Error('nobody waits');
    expect(seen(id, 'recruit:barrier')).toHaveLength(1);
    expect(seen(id, 'recruit:rim:ink').map((s) => s.tint)).toEqual([WARN]);
    expect(seen(id, 'recruit:dots')).toHaveLength(1);
  });

  it('shows two bars and no colour of the player in a fight, and no part on its way', () => {
    const { run, seen, colours } = stage('recruit_held');
    run(2400, 2480);
    expect(seen(OAK, 'recruit:bars')).toHaveLength(1);
    const queue = film('recruit_held').snapshot(2480).view.nodes[OAK]?.recruit_queue ?? 0;
    const dots = seen(OAK, 'recruit:dots');
    expect(dots).toHaveLength(queue);
    const inks = [...dots, ...seen(OAK, 'recruit:band:ink')].map((s) => s.tint);
    for (const tint of inks) {
      expect(tint).not.toBe(colours[0]);
      expect(tint).not.toBe(RECRUIT.light);
    }
  });

  it('gives what it covers now to the line-ups: nothing where nothing stands', () => {
    const { run, view, show } = stage('recruit_quiet');
    run(2400, 2424);
    expect(view.boxesOf(FAIR)).toHaveLength(3);
    const at = ridge.nodes[FAIR];
    const mine = view.boxesOf(FAIR)[0];
    if (at === undefined || mine === undefined) throw new Error('no stack');
    show(2424, 2);
    const near = view.boxesOf(FAIR)[0];
    // On the map they stand at their city at any zoom.
    expect(view.boxes().some((b) => Math.abs(b.x0 - (at.x * 2 + (near?.x0 ?? 0))) < 1e-6)).toBe(
      true,
    );
    run(2510, 2515);
    expect(view.boxesOf(FAIR)).toHaveLength(0);
  });

  it('keeps clear of the row the stack turns into as a fight begins', () => {
    const { run, view, show } = stage('recruit_held');
    run(2400, 2435);
    show(2435.5);
    const queue = film('recruit_held').snapshot(2435).view.nodes[OAK]?.recruit_queue ?? 0;
    expect(view.boxesOf(OAK).length).toBeGreaterThanOrEqual(queue + 3);
  });

  it('makes nothing new while a film runs on, and few textures at all the zooms', () => {
    const { baker, cache, parent, run, show } = stage('recruit_quiet');
    run(2400, 2700);
    const nodes = count(parent);
    const textures = baker.textures.length;
    for (let t = 2400; t <= 2700; t += 0.5) show(t);
    expect(count(parent)).toBe(nodes);
    expect(baker.textures).toHaveLength(textures);
    for (let zoom = 0.4; zoom < 3; zoom += 0.02) show(2424, zoom);
    // Whole sizes from 23 to 35 px, eleven looks at the most a size.
    expect(cache.size).toBeLessThan(MAX_BAKED);
    expect(baker.textures.length).toBeLessThan(220);
  });

  it('destroys what it made', () => {
    const { parent, view, run, cache } = stage('recruit_held');
    run(2400, 2540);
    view.destroy();
    expect(parent.children).toHaveLength(0);
    expect(cache.used).toBe(0);
  });
});
