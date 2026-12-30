/**
 * The client's own map scene (`MapScene`) on a recorded film, with a clock the page moves: at any speed, held
 * at a tick, or stepped from the start of the film as fast as it can be told.
 */
import '@client/render/boot.ts';
import { Application, Assets } from 'pixi.js';
import { interpolateFrame, type RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg, MapFile, PlayerColour, PlayerId, RulesetPublic, SnapshotMsg } from '@client/protocol.gen.ts';
import type { GeoFile } from '@client/map/geography.ts';
import type { MapInteraction, OverlayState } from '@client/render/interaction.ts';
import { createSceneSprites, MapScene, type SceneSprites } from '@client/render/mapScene.ts';
import { renderRules } from '@client/render/renderRules.ts';
import { CANVAS_BACKGROUND, type ColourIds } from '@client/render/style.ts';
import { CONTRAST_COLOUR } from '@client/theme/tokens.ts';

export interface MapData {
  readonly map: MapFile;
  readonly geo: GeoFile;
  readonly background: string;
}
type Diff = { '=': unknown } | { '~': Record<string, Diff> } | { '#': Record<string, Diff> };

export interface Film {
  readonly me: PlayerId;
  readonly map: string;
  readonly rules: RulesetPublic;
  readonly snaps: readonly SnapshotMsg[];
  readonly events: readonly EventMsg[];
  readonly first: number;
  readonly last: number;
}

function apply(old: unknown, diff: Diff): unknown {
  if ('=' in diff) return diff['='];
  if ('~' in diff) {
    const next = { ...(old as Record<string, unknown>) };
    for (const [k, v] of Object.entries(diff['~'])) next[k] = apply(next[k], v);
    return next;
  }
  const next = [...(old as unknown[])];
  for (const [i, v] of Object.entries(diff['#'])) next[Number(i)] = apply(next[Number(i)], v);
  return next;
}

/** What is seen now is kept as seen at tick 0. */
function dated(snap: SnapshotMsg): SnapshotMsg {
  const now = <T extends { readonly tick: number }>(seen: T | null): T | null =>
    seen === null || seen.tick !== 0 ? seen : { ...seen, tick: snap.tick };
  const { view } = snap;
  return {
    ...snap,
    view: {
      ...view,
      nodes: view.nodes.map((n) => ({ ...n, seen: now(n.seen) })),
      edges: view.edges.map((e) => ({
        ...e,
        halves: [
          { ...e.halves[0], seen: now(e.halves[0].seen) },
          { ...e.halves[1], seen: now(e.halves[1].seen) },
        ],
      })),
    },
  };
}

export async function loadFilm(name: string, packed: string): Promise<Film> {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const raw = JSON.parse(text) as { first: SnapshotMsg; diffs: Diff[]; events: EventMsg[]; rules: RulesetPublic };
  const kept = [raw.first];
  for (const d of raw.diffs) kept.push(apply(kept.at(-1), d) as SnapshotMsg);
  const snaps = kept.map(dated);
  const [map = '', , me] = name.split('.');
  return {
    me: me === '1' ? 1 : 0,
    map,
    rules: raw.rules,
    snaps,
    events: raw.events,
    first: snaps[0]?.tick ?? 0,
    last: snaps.at(-1)?.tick ?? 0,
  };
}

/** What the page adds to a frame of the scene, after it and before the picture. */
export interface Extra {
  frame(scene: MapScene, frame: RenderFrame, ms: number): void;
  destroy(): void;
}

/** Steps told without a picture on the way to a tick, ms of the clock each. */
const STEP_MS = 100;

export class Stage {
  readonly app = new Application();
  scene: MapScene | null = null;
  film: Film | null = null;
  tick = 0;
  overlay: OverlayState | null = null;
  private sprites: SceneSprites | null = null;
  private extra: Extra | null = null;
  private clock = 0;

  constructor(private readonly maps: Readonly<Record<string, MapData>>) {}

  async init(canvas: HTMLCanvasElement, host: HTMLElement): Promise<void> {
    await this.app.init({
      canvas,
      resizeTo: host,
      antialias: true,
      resolution: window.devicePixelRatio,
      autoDensity: true,
      autoStart: false,
      sharedTicker: false,
      preserveDrawingBuffer: true,
      background: CANVAS_BACKGROUND,
    });
    this.sprites = createSceneSprites(this.app.renderer);
  }

  mapOf(film: Film): MapFile {
    return (this.maps[film.map] as MapData).map;
  }

  /** A new scene on `film`, at its first tick. */
  async show(film: Film, colour: PlayerColour, extra: (scene: MapScene, colours: ColourIds) => Extra): Promise<void> {
    const data = this.maps[film.map] as MapData;
    await Assets.load(data.background);
    this.extra?.destroy();
    this.scene?.destroy();
    this.film = film;
    this.tick = film.first;
    const colours: ColourIds = film.me === 0 ? [colour, CONTRAST_COLOUR[colour]] : [CONTRAST_COLOUR[colour], colour];
    const interaction = { overlay: () => this.overlay } as unknown as MapInteraction;
    const rules = renderRules(film.rules);
    let told: readonly EventMsg[] = [];
    await new Promise<void>((done) => {
      this.scene = new MapScene(this.app, data.map, undefined, {
        ...(this.sprites === null ? {} : { sprites: this.sprites }),
        source: {
          rules,
          frame: () => this.frame(),
          events: () => {
            const n = film.events.filter((e) => e.tick <= this.tick + 1e-6).length;
            if (n !== told.length) told = film.events.slice(0, n);
            return told;
          },
        },
        interaction,
        player: film.me,
        colours,
        backgroundUrl: data.background,
        geo: data.geo,
        onbackground: () => {
          done();
        },
        onframefailure: (error) => {
          console.error(error);
        },
      });
    });
    this.extra = extra(this.scene as unknown as MapScene, colours);
  }

  private frame(): RenderFrame {
    const film = this.film as Film;
    const i = Math.min(film.snaps.length - 1, Math.max(0, Math.floor(this.tick + 1e-6) - film.first));
    return interpolateFrame(film.snaps[i] as SnapshotMsg, film.snaps[i + 1] ?? null, this.tick);
  }

  /** The scene of this moment, without a picture. */
  private tell(ms: number): void {
    (this.scene as unknown as { onFrame(t: { deltaMS: number }): void }).onFrame({ deltaMS: ms });
    this.extra?.frame(this.scene as MapScene, this.frame(), ms);
  }

  /** On to `tick`, every tick told, no picture. Only forwards: `show` first to go back. */
  run(tick: number): void {
    const { last } = this.film as Film;
    const to = Math.min(last, tick);
    while (this.tick < to) {
      this.tick = Math.min(to, Math.floor(this.tick) + 1);
      this.tell(STEP_MS);
    }
  }

  /** The clock of a running view: whole ticks passed on the way are told by the next picture. */
  play(tick: number): void {
    this.tick = tick;
  }

  /** One picture. */
  draw(ms: number): void {
    this.clock += ms;
    this.tell(ms);
    this.app.renderer.render(this.app.stage);
  }

  look(x: number, y: number, zoom: number): void {
    // `showRect` leaves a margin of 32 px a side.
    const width = this.app.screen.width - 64;
    const height = this.app.screen.height - 64;
    this.scene?.showRect({ x: x - width / 2 / zoom, y: y - height / 2 / zoom, width: width / zoom, height: height / zoom });
  }
  fit(): void {
    this.scene?.fit();
  }
}
