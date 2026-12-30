/**
 * The commands of the match's shapes (`render/pen.ts`) on a 2D canvas, for the picture behind the menu:
 * PixiJS is not loaded there. As a PixiJS `Graphics` does, an outline stays after a `fill` or a `stroke`
 * until the next one is begun.
 */
import type { Pen } from '../render/pen.ts';

/** The CSS of the colours the shapes are inked in: a handful, worked out once. */
const css = new Map<number, string>();

function cssOf(color: number): string {
  let known = css.get(color);
  if (known === undefined) css.set(color, (known = `#${color.toString(16).padStart(6, '0')}`));
  return known;
}

/** `#rrggbb` (the tokens of the page) as a number; `fallback` for anything else. */
export function colourOf(token: string, fallback: number): number {
  return /^#[0-9a-f]{6}$/i.test(token) ? Number.parseInt(token.slice(1), 16) : fallback;
}

export class CanvasPen implements Pen {
  /** The outline has been inked: the next command begins another. */
  private inked = true;

  constructor(private readonly c: CanvasRenderingContext2D) {}

  private path(): CanvasRenderingContext2D {
    if (this.inked) this.c.beginPath();
    this.inked = false;
    return this.c;
  }

  moveTo(x: number, y: number): this {
    this.path().moveTo(x, y);
    return this;
  }

  lineTo(x: number, y: number): this {
    this.path().lineTo(x, y);
    return this;
  }

  arc(x: number, y: number, r: number, from: number, to: number, back = false): this {
    this.path().arc(x, y, r, from, to, back);
    return this;
  }

  poly(points: number[], close = true): this {
    const c = this.path();
    for (let i = 0; i + 1 < points.length; i += 2) {
      const [x, y] = [points[i] ?? 0, points[i + 1] ?? 0];
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    if (close) c.closePath();
    return this;
  }

  fill(color: number): this {
    this.c.fillStyle = cssOf(color);
    this.c.fill();
    this.inked = true;
    return this;
  }

  /** `alpha` is a share of the strength the canvas draws with now. */
  stroke(style: Parameters<Pen['stroke']>[0]): this {
    const { c } = this;
    const base = c.globalAlpha;
    c.strokeStyle = cssOf(style.color);
    c.lineWidth = style.width;
    c.lineCap = style.cap ?? 'butt';
    c.lineJoin = style.join ?? 'miter';
    if (style.alpha !== undefined) c.globalAlpha = base * style.alpha;
    c.stroke();
    c.globalAlpha = base;
    this.inked = true;
    return this;
  }
}
