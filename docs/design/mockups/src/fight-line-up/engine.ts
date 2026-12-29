/**
 * The stage of the mockup: the client's own `MapScene` on a PixiJS application, fed with a recorded
 * case (`record.py`) as a match feeds it with snapshots. Nothing is drawn here.
 */
import '@client/render/boot.ts';
import { Application } from 'pixi.js';
import type { EventMsg, MapFile, RulesetPublic, SnapshotMsg } from '@client/protocol.gen.ts';
import type { GeoFile } from '@client/map/geography.ts';
import type { Point } from '@client/render/camera.ts';
import { interpolateFrame, type RenderFrame } from '@client/net/interpolate.ts';
import type { MapInteraction, OverlayState } from '@client/render/interaction.ts';
import { createSceneSprites, MapScene, type SceneSprites } from '@client/render/mapScene.ts';
import { renderRules, type RenderRules } from '@client/render/renderRules.ts';
import type { RenderSource } from '@client/render/source.ts';
import { CANVAS_BACKGROUND } from '@client/render/style.ts';
import { territoryOf } from '@client/render/territory.ts';
import { LINE_ZOOM, look, WATER, type NodeNow, type PieceLook, type VariantId } from './look.ts';
import { StoryTeller, type Story } from './story.ts';

export interface PageData {
  readonly map: MapFile;
  readonly geo: GeoFile;
  readonly background: string;
  readonly cases: Readonly<Record<string, string>>;
}

type Diff = { '=': unknown } | { '~': Record<string, Diff> } | { '#': Record<string, Diff> };

interface Recording {
  readonly first: SnapshotMsg;
  readonly diffs: readonly (Diff | null)[];
  readonly events: readonly EventMsg[];
  readonly rules: RulesetPublic;
}

/** One recorded case: a snapshot per tick, the events, the rules. */
export interface Film {
  readonly snaps: readonly SnapshotMsg[];
  /** The same snapshots with the client's building icons gated off (C Title draws them). */
  readonly drawn: readonly SnapshotMsg[];
  readonly events: readonly EventMsg[];
  readonly rules: RenderRules;
  readonly start: number;
  /** The stories of its fights and what the client's views are given beside them. */
  staged: Staged | null;
}

/** What the scene draws under the line-ups: the film without what the line-ups show themselves. */
export interface Staged {
  readonly stories: readonly Story[];
  readonly snaps: readonly SnapshotMsg[];
  readonly events: readonly EventMsg[];
  readonly nodes: readonly (readonly NodeNow[])[];
}

function apply(old: unknown, d: Diff): unknown {
  if ('=' in d) return d['='];
  if ('~' in d) {
    const next = { ...(old as Record<string, unknown>) };
    for (const [k, v] of Object.entries(d['~'])) next[k] = apply(next[k], v);
    return next;
  }
  const list = [...(old as unknown[])];
  for (const [k, v] of Object.entries(d['#'])) list[Number(k)] = apply(list[Number(k)], v);
  return list;
}

const FIGHT_EVENTS = new Set(['fight_started', 'fight_round', 'fight_ended', 'fight_group']);

/**
 * The film as the scene gets it while the line-ups are drawn. Three things are taken out or moved, all
 * in the data, so the client's views need no change: the fights with their events and the pieces in them
 * (the line-up stands for them); the store of a place with a fight; and a captured city changes hands
 * when its charge is paid on the picture, a second or two after the tick of the capture.
 */
export function stage(film: Film, map: MapFile): Staged {
  if (film.staged !== null) return film.staged;
  const stories = new StoryTeller(map, film.snaps, film.events).tell();
  const nodes: (readonly NodeNow[])[] = [];
  const snaps = film.drawn.map((s, i) => {
    const on = stories.filter((x) => x.node !== null || x.edge !== null).filter((x) => i >= x.start && i < x.over);
    nodes.push((film.snaps[i] as SnapshotMsg).view.nodes as NodeNow[]);
    if (on.length === 0) return s;
    const held = on.flatMap((x) => x.hides.filter((h) => i < h.helm.gone && i >= (x.endTick ?? h.helm.t0)));
    const groups = new Set(held.filter((h) => h.own).map((h) => h.id));
    const figures = new Set(held.filter((h) => !h.own).map((h) => h.id));
    for (const f of s.view.fights) if (on.some((x) => x.key === f.id)) for (const id of f.groups) groups.add(id);
    const busy = on.filter((x) => i < x.calm);
    const places = new Map(busy.flatMap((x) => (x.node === null ? [] : [[x.node, x] as const])));
    // The garrison that has just taken the city stands in the line-up until it has closed up.
    for (const x of busy)
      if (x.node !== null && x.endTick !== null && i >= x.endTick)
        for (const g of s.view.groups) if (g.location.kind === 'node' && g.location.node === x.node) groups.add(g.id);
    const before = (x: Story): SnapshotMsg | undefined =>
      x.flip !== null && x.endTick !== null && i >= x.endTick && i < x.flip ? film.drawn[x.endTick - 1] : undefined;
    const now = nodes[i] as readonly NodeNow[];
    nodes[i] = now.map((n, id) => {
      const x = places.get(id);
      const old = x === undefined ? undefined : before(x);
      return old === undefined ? n : ((film.snaps[(x?.endTick ?? 1) - 1] as SnapshotMsg).view.nodes[id] as NodeNow);
    });
    return {
      ...s,
      view: {
        ...s.view,
        fights: s.view.fights.filter((f) => !on.some((x) => x.key === f.id)),
        groups: s.view.groups.filter((g) => !groups.has(g.id)),
        // No charge travels to a city on the picture before it is taken there.
        packets: s.view.packets.filter((p) => !on.some((x) => x.node !== null && before(x) !== undefined && (map.edges[p.edge]?.a === x.node || map.edges[p.edge]?.b === x.node))),
        edges: s.view.edges.map((e) => ({ ...e, enemy_groups: e.enemy_groups.filter((g) => !figures.has(g.id)) })),
        // An own plan whose group is held by a fight on the road: its ribbon lay over both sides.
        intents: s.view.intents.filter((t) => t.owner !== 0 || !s.view.groups.some((g) => groups.has(g.id) && g.location.kind === 'edge' && g.order?.planned === true && g.order.dest === t.target && g.location.from_node === t.origin)),
        nodes: s.view.nodes.map((n) => {
          const x = places.get(n.id);
          if (x === undefined) return n;
          const base = before(x)?.view.nodes[n.id] ?? n;
          return {
            ...base,
            warehouse: null,
            seen: base.seen === null ? null : { ...base.seen, enemy_modes: [], enemy_units: 0, enemy_charged: 0, enemy_range: null },
          };
        }),
      },
    };
  });
  const events = film.events
    .filter((e) => !FIGHT_EVENTS.has(e.kind))
    .map((e) => {
      const x = stories.find((y) => y.flip !== null && y.endTick !== null && y.node === e.data['node'] && e.tick === film.start + y.endTick);
      return x === undefined || e.kind !== 'node_captured' ? e : { ...e, tick: film.start + Math.ceil(x.flip ?? 0) };
    })
    .sort((a, b) => a.tick - b.tick);
  const staged = { stories, snaps, events, nodes };
  film.staged = staged;
  return staged;
}

/** Whose land a point is, from a picture of the areas: a lookup, since the placement asks thousands of times. */
function landOf(data: PageData): (x: number, y: number) => number | null {
  const { cells } = territoryOf(data.map, data.geo);
  const { width, height } = data.map.meta;
  const half = 0.5;
  const w = Math.ceil(width * half);
  const h = Math.ceil(height * half);
  const ids = new Int16Array(w * h).fill(WATER);
  const g = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  if (g === null) return () => null;
  cells.forEach((cell, id) => {
    g.clearRect(0, 0, w, h);
    g.beginPath();
    cell.forEach((p, i) => (i === 0 ? g.moveTo(p.x * half, p.y * half) : g.lineTo(p.x * half, p.y * half)));
    g.fill();
    const xs = cell.map((p) => p.x * half);
    const ys = cell.map((p) => p.y * half);
    const x0 = Math.max(0, Math.floor(Math.min(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const wide = Math.min(w, Math.ceil(Math.max(...xs))) - x0;
    const high = Math.min(h, Math.ceil(Math.max(...ys))) - y0;
    if (wide <= 0 || high <= 0) return;
    const { data: px } = g.getImageData(x0, y0, wide, high);
    for (let i = 0; i < wide * high; i++) if ((px[i * 4 + 3] ?? 0) > 127) ids[(y0 + Math.floor(i / wide)) * w + x0 + (i % wide)] = id;
  });
  return (x, y) => {
    const i = Math.floor(x * half);
    const j = Math.floor(y * half);
    return i < 0 || j < 0 || i >= w || j >= h ? null : (ids[j * w + i] ?? null);
  };
}

export async function loadFilm(packed: string): Promise<Film> {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const text = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).text();
  const rec = JSON.parse(text) as Recording;
  const snaps = [rec.first];
  for (const d of rec.diffs) {
    const last = snaps[snaps.length - 1] as SnapshotMsg;
    snaps.push(d === null ? last : (apply(last, d) as SnapshotMsg));
  }
  const drawn = snaps.map((s) => ({
    ...s,
    view: {
      ...s.view,
      nodes: s.view.nodes.map((n) => ({
        ...n,
        has_barracks: n.has_barracks === null ? null : false,
        factory: false,
        building: null,
        factory_build: null,
      })),
    },
  }));
  return { snaps, drawn, events: rec.events, rules: renderRules(rec.rules), start: rec.first.tick, staged: null };
}

const QUIET: OverlayState = {
  selection: null,
  ghosts: [],
  preview: null,
  beacon: null,
  terrain: false,
  reach: [],
  split: [],
  eta: null,
};

export class Stage {
  readonly app = new Application();
  private sprites: SceneSprites | null = null;
  private scene: MapScene | null = null;
  private film: Film | null = null;
  private shown: { count: number; list: readonly EventMsg[] } = { count: -1, list: [] };
  private frameAt: RenderFrame | null = null;
  tick = 0;
  private view = { x: 0, y: 0, scale: 1 };
  /** The last `jump` built the scene again. */
  rebuilt = false;

  constructor(private readonly data: PageData) {
    look.land = landOf(data);
  }

  async init(canvas: HTMLCanvasElement, host: HTMLElement): Promise<void> {
    await this.app.init({
      canvas,
      resizeTo: host,
      antialias: true,
      resolution: window.devicePixelRatio,
      autoDensity: true,
      background: CANVAS_BACKGROUND,
      preserveDrawingBuffer: true,
    });
    this.app.ticker.stop();
    this.sprites = createSceneSprites(this.app.renderer);
  }

  /** Shows `film` as `variant`, the helmets as `piece`; the promise resolves once the background is in. */
  show(film: Film, variant: VariantId, piece: PieceLook = look.piece): Promise<void> {
    look.variant = variant;
    // Today's client is shown as it is.
    look.piece = variant === 'T0' ? 'client' : piece;
    this.film = film;
    this.shown = { count: -1, list: [] };
    this.scene?.destroy();
    this.seek(this.tick);
    return new Promise((resolve) => {
      this.scene = new MapScene(this.app, this.data.map, undefined, {
        sprites: this.sprites ?? undefined,
        source: this.source(film),
        interaction: this.interaction(),
        player: 0,
        colours: look.colours,
        backgroundUrl: this.data.background,
        geo: this.data.geo,
        onbackground: () => {
          resolve();
        },
      });
      this.look(this.view.x, this.view.y, this.view.scale);
    });
  }

  /** The camera: the middle of the view in world units and css px per unit. */
  look(x: number, y: number, scale: number): void {
    this.view = { x, y, scale };
    look.zoom = scale;
    const w = (this.app.screen.width - 64) / scale;
    const h = (this.app.screen.height - 64) / scale;
    this.scene?.showRect({ x: x - w / 2, y: y - h / 2, width: w, height: h });
  }

  /** The render tick, counted from the start of the case. */
  seek(tick: number): void {
    const film = this.film;
    if (film === null) return;
    const last = film.snaps.length - 1;
    this.tick = Math.min(last, Math.max(0, tick));
    const i = Math.min(last, Math.floor(this.tick + 1e-6));
    const staged = this.staged(film);
    const list = staged?.snaps ?? film.drawn;
    look.stories = staged?.stories ?? [];
    look.zero = film.start;
    look.tick = this.tick;
    look.nodes = staged?.nodes[i] ?? ((film.snaps[i] as SnapshotMsg).view.nodes as NodeNow[]);
    this.frameAt = interpolateFrame(list[i] as SnapshotMsg, list[i + 1] ?? null, film.start + this.tick);
    const events = staged?.events ?? film.events;
    const until = film.start + i;
    const count = events.filter((e) => e.tick <= until).length;
    if (count !== this.shown.count) this.shown = { count, list: events.slice(0, count) };
  }

  /** What the line-ups are drawn from; `null` where the client draws the fight itself (T0, far out). */
  private staged(film: Film): Staged | null {
    if (look.variant === 'T0' || this.view.scale < LINE_ZOOM) return null;
    return stage(film, this.data.map);
  }

  /**
   * Goes to `tick` as a match that was watched: the scene is given the frames on the way, so it knows
   * the roads the pieces came by. Backwards it starts the case again.
   */
  async jump(tick: number): Promise<void> {
    if (this.film === null) return;
    let t = this.tick;
    this.rebuilt = tick < t;
    if (this.rebuilt) {
      t = 0;
      this.tick = 0;
      await this.show(this.film, look.variant, look.piece);
    }
    const scene = this.scene as unknown as { onFrame(ticker: { deltaMS: number }): void } | null;
    for (; t < tick; t += 2) {
      this.seek(t);
      scene?.onFrame({ deltaMS: 200 });
    }
    this.seek(tick);
  }

  get length(): number {
    return (this.film?.snaps.length ?? 1) - 1;
  }

  /** One frame now: `ms` of real time since the last (what eases by the clock). */
  draw(ms: number): void {
    look.ms = ms;
    const ticker = this.app.ticker;
    // The ticker is stopped: its listeners (the scene, the renderer) run once, by hand.
    ticker.update(ticker.lastTime + ms);
  }

  /** Lets everything that eases by real time settle, for a still frame. */
  settle(): void {
    for (let i = 0; i < 12; i++) this.draw(100);
  }

  /** Where a point of the map is in the view, css px. */
  place(x: number, y: number): Point {
    const scene = this.scene as unknown as { anchorAt(p: { x: number; y: number }, r: number): Point };
    const at = scene.anchorAt({ x, y }, 0);
    const box = this.app.canvas.getBoundingClientRect();
    return { x: at.x - box.x, y: at.y - box.y };
  }

  get frame(): RenderFrame | null {
    return this.frameAt;
  }

  private source(film: Film): RenderSource {
    return {
      rules: film.rules,
      frame: () => this.frameAt,
      events: () => this.shown.list,
    };
  }

  private interaction(): MapInteraction {
    return { overlay: () => QUIET, click: () => undefined, hover: () => undefined } as MapInteraction;
  }
}
