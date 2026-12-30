/** The client's own `MapScene` on a PixiJS application, fed with a recorded film as a match feeds it. */
import '@client/render/boot.ts';
import { Application } from 'pixi.js';
import { interpolateFrame, type RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg, MapFile, PlayerColour, RulesetPublic, SnapshotMsg } from '@client/protocol.gen.ts';
import type { GeoFile } from '@client/map/geography.ts';
import type { Camera } from '@client/render/camera.ts';
import { createSceneSprites, MapScene, type SceneSprites } from '@client/render/mapScene.ts';
import { renderRules, type RenderRules } from '@client/render/renderRules.ts';
import * as style from '@client/render/style.ts';
import { here } from './now.ts';

export interface MapData {
  readonly map: MapFile;
  readonly geo: GeoFile;
  readonly background: string;
}
type Diff = { '=': unknown } | { '~': Record<string, Diff> } | { '#': Record<string, Diff> };
export interface Film {
  readonly snaps: readonly SnapshotMsg[];
  readonly events: readonly EventMsg[];
  readonly rules: RenderRules;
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

export async function loadFilm(packed: string): Promise<Film> {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const rec = JSON.parse(text) as { first: SnapshotMsg; diffs: Diff[]; events: EventMsg[]; rules: RulesetPublic };
  const snaps = [rec.first];
  for (const d of rec.diffs) snaps.push(apply(snaps.at(-1), d) as SnapshotMsg);
  return { snaps, events: rec.events, rules: renderRules(rec.rules) };
}

/** The top bar of a match covers this much of the screen, css px: "fit map" keeps the map out of it. */
export const BAR = 54;
const INSETS = { left: 0, top: BAR, right: 0, bottom: 0 };

interface Controller {
  camera: Camera;
  current: Camera;
  fitted: boolean;
  moveNow(camera: Camera): void;
  fitNow(): void;
}
interface Inside {
  controller: Controller;
  onFrame(ticker: { deltaMS: number }): void;
}

export class Stage {
  readonly app = new Application();
  sprites: SceneSprites | null = null;
  scene: MapScene | null = null;
  private film: Film | null = null;
  private frameAt: RenderFrame | null = null;
  private shown: { count: number; list: readonly EventMsg[] } = { count: -1, list: [] };
  tick = 0;

  async init(canvas: HTMLCanvasElement, width: number, height: number, density: number): Promise<void> {
    await this.app.init({ canvas, width, height, antialias: true, resolution: density, autoDensity: true, background: style.CANVAS_BACKGROUND, preserveDrawingBuffer: true });
    this.app.ticker.stop();
    this.sprites = createSceneSprites(this.app.renderer);
    here.screen = this.sprites.screen;
    // After the scene has placed its pieces and before the picture is drawn: the numbers are measured.
    this.app.ticker.add(() => {
      for (const token of here.tokens) token.fit();
    }, undefined, -10);
  }

  size(width: number, height: number, density: number): void {
    this.app.renderer.resize(width, height, density);
  }

  get inside(): Inside {
    return this.scene as unknown as Inside;
  }

  show(film: Film, data: MapData, colours: readonly [PlayerColour, PlayerColour]): Promise<void> {
    const big = here.look === 'E';
    (style as unknown as { setLeastSide(px: number): void }).setLeastSide(big ? 26 : 20);
    (style.PLACE_EDGE.step as { most: number }).most = big ? 9 : 3;
    this.film = film;
    this.shown = { count: -1, list: [] };
    this.scene?.destroy();
    here.tokens.clear();
    this.seek(this.tick);
    return new Promise((resolve) => {
      this.scene = new MapScene(this.app, data.map, INSETS, {
        sprites: this.sprites ?? undefined,
        source: { rules: film.rules, frame: () => this.frameAt, events: () => this.shown.list },
        player: 0,
        colours,
        backgroundUrl: data.background,
        geo: data.geo,
        onframefailure: (error) => {
          console.error(error);
        },
        onbackground: () => {
          resolve();
        },
      });
    });
  }

  seek(tick: number): void {
    const film = this.film;
    if (film === null) return;
    const last = film.snaps.length - 1;
    this.tick = Math.min(last, Math.max(0, tick));
    const i = Math.min(last, Math.floor(this.tick + 1e-6));
    const base = film.snaps[i] as SnapshotMsg;
    const start = (film.snaps[0] as SnapshotMsg).tick;
    this.frameAt = interpolateFrame(base, film.snaps[i + 1] ?? null, start + this.tick);
    here.feet = new Set(here.look === 'now' ? [] : base.view.nodes.filter((n) => {
      if (n.detail !== 'fog' && n.owner !== 0 && n.seen !== null && n.seen.enemy_range !== null && n.seen.enemy_modes.length > 0) return true;
      if (here.look !== 'C') return false;
      const own = base.view.groups.some((g) => g.location.kind === 'node' && g.location.node === n.id);
      return own || (n.detail !== 'fog' && n.owner !== 0 && n.seen !== null && n.seen.enemy_modes.length > 0 && n.seen.enemy_units !== null);
    }).map((n) => n.id));
    const until = base.tick;
    const count = film.events.filter((e) => e.tick <= until).length;
    if (count !== this.shown.count) this.shown = { count, list: film.events.slice(0, count) };
  }

  /** Goes to `tick` as a match that was watched, so the scene knows the roads the pieces came by. */
  walk(tick: number): void {
    for (let t = this.tick; t < tick; t += 2) {
      this.seek(t);
      this.inside.onFrame({ deltaMS: 200 });
    }
    this.seek(tick);
  }

  get camera(): Camera {
    return this.inside.controller.current;
  }
  fit(): void {
    this.inside.controller.fitNow();
  }
  move(camera: Camera): void {
    this.inside.controller.fitted = false;
    this.inside.controller.moveNow(camera);
  }

  draw(ms: number): void {
    here.zoom = this.camera.scale;
    const { ticker } = this.app;
    ticker.update(ticker.lastTime + ms);
  }
  settle(): void {
    for (let i = 0; i < 12; i++) this.draw(100);
  }
}
