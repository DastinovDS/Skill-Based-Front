import { Container, Graphics } from 'pixi.js';
import type { MapFile } from '@client/protocol.gen.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { captionScale } from '@client/render/nameLayout.ts';
import { reducedMotion } from '@client/render/motion.ts';
import { ownerColor, playerColours } from '@client/render/style.ts';
import { NameView as Client } from 'real:nameView';
import { look } from '../look.ts';
import { drawWork, HAMMER } from './hammer.ts';
import { TITLE_ICON, titleIcon } from './titleIcon.ts';

const KINDS = ['barracks', 'factory'] as const;
/** What a build costs and how long it takes under `mvp-7` (charges, ticks). */
const BUILD = { barracks: { cost: 3, ticks: 100 }, factory: { cost: 4, ticks: 100 } } as const;
/** A build that a capture has stopped loses its colour, sinks and fades (ticks). */
const STOPPED = 6;

/** The client's place names with the buildings of C Title (#1065) and the builds of C Hammer (#1078). */
export class NameView extends Client {
  private readonly icons = new Map<string, Graphics>();
  private readonly works = new Map<string, Graphics>();
  private readonly stops = new Map<string, { tick: number; done: number }>();
  private readonly places: MapFile;
  private zoom = 1;

  constructor(map: MapFile, layers: MapLayers, radiusOf: (n: number) => number, resolution: number) {
    super(map, layers, radiusOf, resolution);
    this.places = map;
    nameViews.last = this;
  }

  override setCameraScale(scale: number): void {
    super.setCameraScale(scale);
    this.zoom = scale;
    this.note();
  }

  private boxOf(id: number): Container | undefined {
    return (this as unknown as { captions: ({ box: Container } | null)[] }).captions[id]?.box;
  }

  override refresh(withBar?: ReadonlySet<number>): void {
    super.refresh(withBar);
    const colours = playerColours(0, look.colours);
    for (const node of this.places.nodes) {
      const box = this.boxOf(node.id);
      const seen = look.nodes[node.id];
      if (box === undefined || seen === undefined) continue;
      const size = this.sizeOf(node.id);
      for (const kind of KINDS) {
        const has = seen.owner !== null && (kind === 'barracks' ? seen.has_barracks === true : seen.factory);
        const key = `${String(node.id)}:${kind}`;
        let icon = this.icons.get(key);
        if (icon === undefined) {
          if (!has) continue;
          icon = box.addChild(new Graphics());
          icon.scale.set(TITLE_ICON.size / TITLE_ICON.box);
          this.icons.set(key, icon);
        }
        icon.visible = has;
        if (!has || size === null || seen.owner === null) continue;
        icon.context = titleIcon(kind, ownerColor(colours, seen.owner), seen.owner !== 0);
        icon.position.set(this.reach(size.width, kind, TITLE_ICON.size), 2 + 7.7 + TITLE_ICON.lift);
      }
    }
    this.note();
  }

  private reach(width: number, kind: 'barracks' | 'factory', size: number): number {
    // The outline of the caption (3 px) counts in its measured width.
    const r = (width - 3) / 2 + TITLE_ICON.gap + TITLE_ICON.half * size * 0.95;
    return kind === 'barracks' ? -r : r;
  }

  /** The builds, every frame: the hammer moves with the render tick. */
  animate(): void {
    const now = look.zero + look.tick;
    for (const node of this.places.nodes) {
      const box = this.boxOf(node.id);
      const seen = look.nodes[node.id];
      const size = this.sizeOf(node.id);
      if (box === undefined || seen === undefined || size === null) continue;
      for (const kind of KINDS) {
        const build = kind === 'barracks' ? seen.building : seen.factory_build;
        const key = `${String(node.id)}:${kind}`;
        let g = this.works.get(key);
        const stopped = this.stops.get(key);
        if (build === null && stopped === undefined) {
          if (g !== undefined) g.visible = false;
          continue;
        }
        if (g === undefined) {
          g = box.addChild(new Graphics());
          this.works.set(key, g);
        }
        g.clear();
        g.visible = true;
        const { cost, ticks } = BUILD[kind];
        const done = build?.done_tick === null || build?.done_tick === undefined ? 0 : ticks - (build.done_tick - now);
        const built = kind === 'barracks' ? seen.has_barracks === true : seen.factory;
        if (build !== null) this.stops.set(key, { tick: now, done });
        const q = build !== null || stopped === undefined ? 0 : (now - stopped.tick) / STOPPED;
        if (built || q >= 1 || q < 0) {
          this.stops.delete(key);
          g.visible = false;
          continue;
        }
        const x = this.reach(size.width, kind, HAMMER.size);
        g.alpha = 1 - q;
        drawWork(g, x, 2 + 5.4 + 7 * q, {
          kind,
          color: q > 0 ? 0x8d8779 : ownerColor(playerColours(0, look.colours), seen.owner ?? 0),
          dir: kind === 'barracks' ? -1 : 1,
          cost,
          owed: build?.owed ?? 0,
          done: build === null ? (stopped?.done ?? 0) : done,
          total: ticks,
          still: reducedMotion() || q > 0,
        });
      }
    }
  }

  /** Tells the line-ups where the names stand, with the buildings beside them. */
  private note(): void {
    look.names.clear();
    const z = this.zoom;
    const s = captionScale(z) * z;
    for (const node of this.places.nodes) {
      const box = this.boxOf(node.id);
      const size = this.sizeOf(node.id);
      if (box === undefined || size === null || !box.visible) continue;
      const seen = look.nodes[node.id];
      const w = ((size.width - 3) / 2) * s;
      const left = seen?.has_barracks === true ? TITLE_ICON.size + 2 : (seen?.building ?? null) !== null ? 36 : 0;
      const right = seen?.factory === true ? TITLE_ICON.size + 2 : (seen?.factory_build ?? null) !== null ? 36 : 0;
      const y = box.y * z;
      look.names.set(node.id, { x0: node.x * z - w - left * s, x1: node.x * z + w + right * s, y0: y + (left === 36 || right === 36 ? -8 : 2) * s, y1: y + size.height * s });
    }
  }
}

export const nameViews: { last: NameView | null } = { last: null };
