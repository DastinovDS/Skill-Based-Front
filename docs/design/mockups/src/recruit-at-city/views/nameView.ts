import type { Container} from 'pixi.js';
import { Graphics, GraphicsContext } from 'pixi.js';
import { reducedMotion } from '@client/render/motion.ts';
import { CASING, INK, ownerColor, sideColours } from '@client/render/style.ts';
import { NameView as Titles } from '../../fight-line-up/views/nameView.ts';
import { titleIcon } from '../../fight-line-up/views/titleIcon.ts';
import { look } from '../../fight-line-up/look.ts';
import { lookOf } from '../looks.ts';
import { now } from '../now.ts';

export * from '../../fight-line-up/views/nameView.ts';

interface Inside {
  readonly icons: Map<string, Graphics>;
  readonly captions: ({ box: Container } | null)[];
}

const WARM = 0xfff3d6;

/** The names with their buildings; a barracks whose city makes a unit shows quietly that it works. */
export class NameView extends Titles {
  private readonly work = new Map<number, Graphics>();

  override refresh(withBar?: ReadonlySet<number>): void {
    super.refresh(withBar);
    if (now.v !== 'T0') return;
    // Today's client has the buildings in the open beside the city.
    for (const icon of (this as unknown as Inside).icons.values()) icon.visible = false;
  }

  override animate(): void {
    if (now.v === 'T0') return;
    super.animate();
    const { icons, captions } = this as unknown as Inside;
    const map = now.map;
    if (map === null) return;
    const t = look.tick;
    const still = reducedMotion();
    const how = lookOf(now.v).barracks;
    const color = ownerColor(sideColours(0), 0);
    for (const node of map.nodes) {
      const icon = icons.get(`${String(node.id)}:barracks`);
      const box = captions[node.id]?.box;
      let g = this.work.get(node.id);
      const s = icon?.visible === true && look.nodes[node.id]?.owner === 0 ? (now.timeline?.now(node.id, t, { step: (p) => p }) ?? null) : null;
      if (icon === undefined || box === undefined || s === null || (s.n === 0 && !s.halt)) {
        if (g !== undefined) g.visible = false;
        if (icon !== undefined && how === 'mast' && icon.visible && look.nodes[node.id]?.owner === 0) icon.context = titleIcon('barracks', color, false);
        continue;
      }
      if (g === undefined) {
        g = box.addChild(new Graphics());
        this.work.set(node.id, g);
      }
      g.visible = true;
      g.clear();
      g.position.copyFrom(icon.position);
      g.scale.copyFrom(icon.scale);
      const runs = !s.halt && !s.waits;
      const sec = t / 10;
      const door = (alpha: number, tint = WARM): void => {
        g.rect(-3, 3, 6, 6).fill({ color: tint, alpha });
      };
      if (how === 'door' && runs) {
        const a = still ? 0.9 : 0.78 + 0.18 * Math.sin(sec * Math.PI);
        for (const [r, q] of [[7.5, 0.1], [5.5, 0.16]] as const) g.circle(0, 6, r).fill({ color: WARM, alpha: q * a });
        door(a);
      }
      if (how === 'light' && runs) {
        // The door stands open, its light lies on the ground.
        door(0.95);
        const a = still ? 0.42 : 0.36 + 0.1 * Math.sin(sec * Math.PI);
        g.poly([-3, 9.2, 3, 9.2, 7.5, 14, -7.5, 14]).fill({ color: WARM, alpha: a });
      }
      if (how === 'blink' && runs) {
        const k = (s.p * 3) % 1;
        door(still ? 0.75 : 0.35 + 0.6 * (1 - Math.min(1, k / 0.55)));
      }
      if (how === 'pennant' && runs) flag(g, 0, -8.5, 10.5, color, still ? 0 : sec * 5.2);
      if (how === 'mast') {
        icon.context = bare(color);
        // At work the pennant is at the top of a tall pole; while nothing is made it hangs at half-mast.
        const at = runs ? 1 : 0.42;
        g.moveTo(0, -8.5).lineTo(0, -21).stroke({ width: 4.6, color: CASING, alpha: 0.92 });
        flag(g, 0, -8.5 - 12.2 * at + 5, 5, color, runs && !still ? sec * 4.5 : null);
        g.moveTo(0, -8.5).lineTo(0, -21).stroke({ width: 1.6, color: INK });
      }
    }
  }
}

/** A pennant on a pole from `y` upward, waving by `phase` (`null`: it hangs). */
function flag(g: Graphics, x: number, y: number, pole: number, color: number, phase: number | null): void {
  const top = y - pole;
  const n = 6;
  const long = phase === null ? 4.4 : 9.5;
  const wave = (i: number): number => (phase === null ? i * 0.55 : Math.sin(phase - i * 1.05) * 0.28 * i);
  const upper = Array.from({ length: n + 1 }, (_, i) => [x + (long * i) / n, top + wave(i) + (i / n) * 2.5]);
  const lower = Array.from({ length: n + 1 }, (_, i) => [x + (long * i) / n, top + 5.6 + wave(i) - (i / n) * 2.5]).reverse();
  const shape = [...upper, ...lower].flat();
  g.moveTo(x, y).lineTo(x, top).stroke({ width: 4.6, color: CASING, alpha: 0.92 });
  g.poly(shape).stroke({ width: 4, color: CASING, alpha: 0.92, join: 'round' });
  g.poly(shape).fill(color).stroke({ width: 1, color: INK, join: 'round' });
  g.moveTo(x, y).lineTo(x, top - 0.6).stroke({ width: 1.6, color: INK });
}

let plain: { color: number; context: GraphicsContext } | null = null;
/** The barracks of C Title without its little pennant. */
function bare(color: number): GraphicsContext {
  if (plain?.color === color) return plain.context;
  const src = titleIcon('barracks', color, false);
  const context = new GraphicsContext();
  // The pennant is the last two parts of the icon and the two of its casing after the first.
  context.instructions.push(...src.instructions.filter((_, i, all) => i !== 1 && i !== 2 && i < all.length - 3));
  plain = { color, context };
  return context;
}
