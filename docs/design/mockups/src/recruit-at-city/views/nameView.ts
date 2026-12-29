import type { Container} from 'pixi.js';
import { Graphics } from 'pixi.js';
import { reducedMotion } from '@client/render/motion.ts';
import { NameView as Titles } from '../../fight-line-up/views/nameView.ts';
import { look } from '../../fight-line-up/look.ts';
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
    for (const node of map.nodes) {
      const icon = icons.get(`${String(node.id)}:barracks`);
      const box = captions[node.id]?.box;
      let g = this.work.get(node.id);
      const s = icon?.visible === true && look.nodes[node.id]?.owner === 0 ? (now.timeline?.now(node.id, t, { step: (p) => p }) ?? null) : null;
      if (icon === undefined || box === undefined || s === null || (s.n === 0 && !s.halt)) {
        if (g !== undefined) g.visible = false;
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
      // The door is lit while a unit is made.
      if (s.halt || s.waits) continue;
      const a = still ? 0.9 : 0.78 + 0.18 * Math.sin((t / 10) * Math.PI);
      for (const [r, q] of [[7.5, 0.1], [5.5, 0.16]] as const) g.circle(0, 6, r).fill({ color: WARM, alpha: q * a });
      g.rect(-3, 3, 6, 6).fill({ color: WARM, alpha: a });
    }
  }
}
