/**
 * The helmets of the picture behind the menu, inked once on small canvases in the looks of the match
 * (`render/helmetInk.ts`) and copied from there in every frame (#1148): nothing is drawn or made anew
 * while the picture runs. One stamp a look, side, level of charge and step of the density, for one pair
 * of colours; when these change the old ones are let go.
 */
import {
  CHIP_HELMET_WIDTH,
  FALLEN_LOOK,
  inkChip,
  inkFallen,
  inkFallenRim,
  inkHelmetBack,
  inkHelmetLevel,
} from '../render/helmetInk.ts';
import { helmetWidth } from '../render/helmetFit.ts';
import { HELMET_ENGRAVED, UNIT_SIDES } from '../render/style.ts';
import { helmet, helmetExtent } from '../units/helmet.ts';
import { CanvasPen } from './canvasPen.ts';

/** What a stamp shows: a unit of a line-up, one that fell, or a group with this share of charges. */
export type Look = 'charged' | 'empty' | 'fallen' | number;

/** The width the helmet of a group is inked at, the smallest one of the match. */
export const GROUP_HELMET_WIDTH = helmetWidth(UNIT_SIDES[0], false);

interface Stamp {
  readonly image: HTMLCanvasElement;
  /** The box of the drawing round the middle of the helmet, in the units it is inked in. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const widthOf = (look: Look): number =>
  typeof look === 'number' ? GROUP_HELMET_WIDTH : CHIP_HELMET_WIDTH;

/** Inks a helmet round the origin of `c`, facing right; a line is at least `1 / density` wide. */
function ink(
  c: CanvasRenderingContext2D,
  look: Look,
  side: 0 | 1,
  color: number,
  density: number,
): void {
  const g = new CanvasPen(c);
  const kind = side === 0 ? 'own' : 'enemy';
  const hair = (width: number): number => Math.max(width, 1 / density);
  if (look === 'fallen') {
    const strength = c.globalAlpha;
    c.globalAlpha = strength * FALLEN_LOOK.rim.alpha;
    inkFallenRim(g, kind, hair);
    c.globalAlpha = strength;
    inkFallen(g, kind, color, hair);
    return;
  }
  if (typeof look !== 'number') {
    inkChip(g, look, kind, color, hair);
    return;
  }
  const h = helmet(kind, GROUP_HELMET_WIDTH);
  inkHelmetBack(g, h, kind, color, look <= 0, HELMET_ENGRAVED.casing, hair);
  if (look <= 0) return;
  // The charge stands in the dome from the bottom up to its level.
  const box = helmetExtent(h);
  const top = h.domeBottom - look * (h.domeBottom - h.domeTop);
  c.save();
  c.beginPath();
  c.rect(
    box.left - 4,
    look >= 1 ? box.top - 4 : top,
    box.right - box.left + 8,
    box.bottom + 8 - top,
  );
  c.clip();
  inkHelmetLevel(g, h, color, hair);
  c.restore();
}

/** `null`: there is no canvas to ink on. */
const stamps = new Map<string, Stamp | null>();
let made = '';

function stampOf(
  look: Look,
  side: 0 | 1,
  colours: readonly [number, number],
  density: number,
): Stamp | null {
  const of = colours.join();
  if (of !== made) {
    stamps.clear();
    made = of;
  }
  const key = `${String(look)}/${String(side)}/${density.toFixed(3)}`;
  const known = stamps.get(key);
  if (known !== undefined) return known;
  if (typeof document === 'undefined') return null;
  const e = helmetExtent(helmet(side === 0 ? 'own' : 'enemy', widthOf(look)));
  const [x, y] = [e.left - 4, e.top - 4];
  const [w, h] = [e.right - e.left + 8, e.bottom - e.top + 8];
  const image = document.createElement('canvas');
  image.width = Math.ceil(w * density);
  image.height = Math.ceil(h * density);
  const c = contextOf(image);
  if (c === null) {
    stamps.set(key, null);
    return null;
  }
  c.setTransform(density, 0, 0, density, -x * density, -y * density);
  ink(c, look, side, colours[side], density);
  const stamp = { image, x, y, w: image.width / density, h: image.height / density };
  stamps.set(key, stamp);
  return stamp;
}

function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

/** The steps of the density, so that a helmet that grows a little keeps its stamp. */
const STEP = 1.25;

/**
 * Puts a helmet of `width` px at `(x, y)`; `face`: 1 looks right, -1 left, in between it turns. Without
 * a canvas to ink on it is drawn straight away. `ratio`: the pixels of the screen a CSS px has.
 */
export function putHelmet(
  c: CanvasRenderingContext2D,
  look: Look,
  side: 0 | 1,
  colours: readonly [number, number],
  at: { readonly x: number; readonly y: number; readonly width: number; readonly face: number },
  alpha = 1,
  ratio = 1,
): void {
  if (alpha <= 0) return;
  const k = at.width / widthOf(look);
  const wide = Math.abs(at.face) < 0.12 ? 0.12 * Math.sign(at.face || 1) : at.face;
  const density = STEP ** Math.ceil(Math.log(k * ratio) / Math.log(STEP) - 1e-6);
  c.save();
  c.globalAlpha *= alpha;
  c.translate(at.x, at.y);
  c.scale(wide * k, k);
  const stamp = stampOf(look, side, colours, density);
  if (stamp === null) ink(c, look, side, colours[side], density);
  else c.drawImage(stamp.image, stamp.x, stamp.y, stamp.w, stamp.h);
  c.restore();
}
