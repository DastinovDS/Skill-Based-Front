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
import type { MapInteraction, OverlayState, PickHit } from '@client/render/interaction.ts';
import { createSceneSprites, MapScene, type SceneSprites } from '@client/render/mapScene.ts';
import { renderRules, type RenderRules } from '@client/render/renderRules.ts';
import type { RenderSource } from '@client/render/source.ts';
import { CANVAS_BACKGROUND } from '@client/render/style.ts';
import { look, type VariantId } from './look.ts';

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
  /**
   * The same snapshots as the client draws them: its building icons gated off (C Title draws them),
   * and in `asleep`, for the variants, also without the store of a place with a fight.
   */
  readonly drawn: readonly SnapshotMsg[];
  readonly asleep: readonly SnapshotMsg[];
  readonly events: readonly EventMsg[];
  readonly rules: RenderRules;
  readonly start: number;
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

/** The node a group on a road left. */
function origin(group: SnapshotMsg['view']['groups'][number]): number | null {
  return group.location.kind === 'edge' ? group.location.from_node : null;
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
  const gated = (sleep: boolean): SnapshotMsg[] =>
    snaps.map((s) => {
      const fights = new Set(s.view.fights.map((f) => f.node));
      // An own plan whose group is held by a fight on the road: its ribbon lay over both pieces.
      const held = new Set(s.view.fights.filter((f) => f.node === null).flatMap((f) => f.groups));
      const stuck = s.view.groups.filter((g) => held.has(g.id) && g.order?.planned === true);
      const intents = sleep
        ? s.view.intents.filter((i) => i.owner !== 0 || !stuck.some((g) => g.order?.dest === i.target && i.origin === origin(g)))
        : s.view.intents;
      return {
        ...s,
        view: {
          ...s.view,
          intents,
          nodes: s.view.nodes.map((n) => ({
            ...n,
            has_barracks: n.has_barracks === null ? null : false,
            factory: false,
            warehouse: sleep && fights.has(n.id) ? null : n.warehouse,
          })),
        },
      };
    });
  return { snaps, drawn: gated(false), asleep: gated(true), events: rec.events, rules: renderRules(rec.rules), start: rec.first.tick };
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
  selected: number | null = null;
  hovered: { node: number | null; group: string | null } | null = null;
  onpick: (hit: PickHit | null) => void = () => undefined;
  onhover: (hit: PickHit | null) => void = () => undefined;
  private view = { x: 0, y: 0, scale: 1 };
  /** The last `jump` built the scene again. */
  rebuilt = false;

  constructor(private readonly data: PageData) {}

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

  /** Shows `film` in the look `variant`; the promise resolves once the background is in. */
  show(film: Film, variant: VariantId): Promise<void> {
    look.variant = variant;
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
    const list = look.variant === 'T0' ? film.drawn : film.asleep;
    const a = list[i] as SnapshotMsg;
    look.fighting = new Set(a.view.fights.flatMap((f) => (f.node === null ? [] : [f.node])));
    this.frameAt = interpolateFrame(a, list[i + 1] ?? null, film.start + this.tick);
    look.nodes = (film.snaps[i] as SnapshotMsg).view.nodes;
    const until = film.start + i;
    const count = film.events.filter((e) => e.tick <= until).length;
    if (count !== this.shown.count) this.shown = { count, list: film.events.slice(0, count) };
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
      await this.show(this.film, look.variant);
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

  anchor(node: number): ReturnType<MapScene['nodeAnchor']> {
    return this.scene?.nodeAnchor(node) ?? null;
  }

  groupAnchor(id: string): ReturnType<MapScene['groupAnchor']> {
    return this.scene?.groupAnchor(id) ?? null;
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
    return {
      overlay: () => {
        look.focus = this.hovered?.node ?? this.selected;
        return {
          ...QUIET,
          selection: this.selected === null ? null : { kind: 'node', id: this.selected },
          hover: this.hovered,
        };
      },
      click: (hit) => {
        this.onpick(hit);
      },
      hover: (hit) => {
        this.onhover(hit);
      },
    } as MapInteraction;
  }
}
