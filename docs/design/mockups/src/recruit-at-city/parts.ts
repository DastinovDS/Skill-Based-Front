/**
 * The unit under way: three real parts are set onto the helmet that is not begun, one a second. The brim
 * with its strap comes from the side, the smaller lining comes down on it, the shell covers both. The
 * part under way is light and takes the player's colour once it is in place. A pure function of the
 * share that is made; the times are shares of a part's second.
 */
import { CASING, INK } from '@client/render/style.ts';
import { easeSettle, easeTravel } from '@client/theme/tokens.ts';
import { helmetLines, type Point } from '@client/units/helmet.ts';
import { lookNow } from './looks.ts';
import { now } from './now.ts';
import { BAND, DOME, mixColor, RIM, STRAP, type Line, type Pen } from './pen.ts';

export const PARTS = 3;
/** The part under way (`lightOf`): the ivory of the ink lines, the white of the light on the capacity ring. */
const LIGHT = INK;
export const WHITE = 0xfffaf0;
/** How far each part comes, css px at the normal zoom: as far for a smaller helmet. */
const WAY = { brim: { x: 12, y: -1.44 }, strap: (-95 * Math.PI) / 180, lining: -7.8, shell: -10.2 } as const;
/** The middle of the dome's lower edge: the lining stands on it. */
const FOOT: Point = { x: (DOME[0] as Point).x + 37, y: (DOME[0] as Point).y };
const HINGE = STRAP[0] as Point;

const share = (q: number, a: number, b: number): number => Math.min(1, Math.max(0, (q - a) / (b - a)));
const soft = (x: number): number => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));
const moved = (l: Line, dx: number, dy: number): Line => (dx === 0 && dy === 0 ? l : l.map((p) => ({ x: p.x + dx, y: p.y + dy })));
function turned(l: Line, about: Point, a: number): Line {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return l.map((p) => ({ x: about.x + (p.x - about.x) * c - (p.y - about.y) * s, y: about.y + (p.x - about.x) * s + (p.y - about.y) * c }));
}

/** How light a part is `q` seconds after its work began: until it lies in its place, then it takes the colour. */
export const lightAt = (q: number): number => 1 - soft(share(q, 0.9, 1.3));

/** The relative luminance of a colour (WCAG). */
const luminance = (c: number): number => {
  const part = (s: number): number => {
    const v = ((c >> s) & 255) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * part(16) + 0.7152 * part(8) + 0.0722 * part(0);
};
const contrast = (a: number, b: number): number => {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05];
  return Math.max(x, y) / Math.min(x, y);
};
/**
 * The part under way in the player colour `color`: the ivory of every ink line on the map, or a warm
 * white in a pale colour (Glacier, Shell), from which the ivory would not differ.
 */
export const lightOf = (color: number): number => (now.pale && contrast(LIGHT, color) < 1.3 ? WHITE : LIGHT);

/**
 * The parts of a unit `made` (0..1) over its blank helmet. `halt`: 1 while nothing is made (a fight):
 * only parts in their place show, and none is light. `still`: less motion, the same without the grey.
 */
export function parts(p: Pen, x: number, y: number, w: number, made: number, tone: number, light: number, alpha: number, halt: number, still: boolean): void {
  const at = made * PARTS;
  const there = Math.floor(at + 1e-6);
  const k = w / 100;
  const { lining: small } = lookNow();
  // Units of the helmet a css px of the way is, at any zoom.
  const way = 100 / now.size;
  const lines = helmetLines(w);
  // A part on its way leaves as the fight begins and is there again as it ends.
  const seen = (i: number): number => (i < there ? 1 : at <= i || still ? 0 : soft(share(at - i, 0.02, 0.22)) * (1 - halt)) * alpha;
  const ink = (i: number): number => mixColor(tone, light, still ? 0 : lightAt(at - i) * (1 - halt));
  /** How far a part has come. */
  const come = (i: number, a: number, b: number, ease: (q: number) => number): number => (i < there ? 1 : ease(share(at - i, a, b)));
  const down = come(2, 0.3, 0.92, easeTravel);

  if (seen(1) > 0) {
    const lift = WAY.lining * way * (1 - come(1, 0.3, 0.9, easeTravel));
    const [lx, ly] = [x + FOOT.x * (1 - small) * k, y + (FOOT.y * (1 - small) + lift) * k];
    p.spent(lx, ly, w * small, tone, seen(1), 0.2 * halt);
    p.line(RIM, lx, ly, w * small, lines.edge, ink(1), seen(1));
    // The shell brings the whole inside with it.
    if (seen(2) > 0) p.spent(x, y, w, tone, seen(2) * share(down, 0.6, 1));
  }
  if (seen(0) > 0) {
    const off = 1 - come(0, 0.2, 0.65, easeSettle);
    const swing = come(0, 0.4, 0.9, easeTravel);
    const band = moved(BAND, WAY.brim.x * way * off, WAY.brim.y * way * off);
    const strap = swing < 1 ? turned(STRAP, HINGE, WAY.strap * (1 - swing)) : STRAP;
    p.line(band, x, y, w, lines.casing * 0.85, CASING, seen(0));
    p.line(strap, x, y, w, lines.casing * 0.8, CASING, seen(0) * share(swing, 0, 0.15));
    p.line(band, x, y, w, lines.band, ink(0), seen(0));
    p.line(strap, x, y, w, lines.strap, ink(0), seen(0) * share(swing, 0, 0.15));
  }
  if (seen(2) > 0) {
    const rim = moved(RIM, 0, WAY.shell * way * (1 - down));
    p.line(rim, x, y, w, lines.casing * 0.8, CASING, seen(2));
    p.line(rim, x, y, w, lines.edge, ink(2), seen(2));
    if (down >= 1) {
      p.line(BAND, x, y, w, lines.band, tone, seen(2));
      p.line(STRAP, x, y, w, lines.strap, tone, seen(2));
    }
  }
}
