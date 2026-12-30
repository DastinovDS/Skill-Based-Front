/**
 * Where the place names of the map (#449) sit and when they show. Pure geometry and rules, no
 * PixiJS and no DOM. The names are the map's own (`MapNodeFile.name`, DEC-23, item 4): nothing is
 * decided here, the client only draws them.
 *
 * A caption is drawn at a constant size on screen (`fontSize` CSS px, never below the 12 px
 * minimum of ui-style 22) under the signs of its place, so it keeps its size at every zoom, and it
 * hides when the map is zoomed out so far that the captions would crowd each other.
 */
import type { NodeKind } from '../protocol.gen.ts';

/** A city or capital, or a province: a province gets the lighter caption and hides first. */
export type CaptionKind = 'city' | 'province';

/** The smallest caption on screen, CSS px (ui-style 22, "Minimum size"). */
export const CAPTION_MIN_PX = 12;

export const CAPTION = {
  /**
   * EB Garamond (#1207, ui-style 99): size, weight and dark halo on screen, a province smaller, lighter
   * and a little fainter than a city. The box of the font has more air on top than the letters need: the
   * line is lifted by `lift` px.
   */
  city: { fontSize: 17, weight: '700', alpha: 1, halo: 3.2, lift: 4, minScale: 0.45 },
  province: { fontSize: 16, weight: '600', alpha: 0.9, halo: 3, lift: 3, minScale: 0.7 },
  /** Air between the signs of a place and the caption, screen px. */
  gapPx: 2,
  /** From the top of the box of the font to the foot of its letters, a share of the font size. */
  line: 1.265,
  /** The room a hammer at work takes over its building when no name stands beside it, screen px. */
  hammer: 6,
} as const;

export function captionKind(kind: NodeKind): CaptionKind {
  return kind === 'province' ? 'province' : 'city';
}

/**
 * Does the caption of a place of `kind` show at camera scale `scale` (CSS px per world unit)? The
 * zoom threshold is per kind: a province, the smaller and the more numerous, hides first.
 */
export function captionVisible(kind: CaptionKind, scale: number): boolean {
  return scale >= CAPTION[kind].minScale;
}

/** The foot of the letters of a caption, screen px below the place it begins at. */
export function captionFoot(kind: CaptionKind): number {
  const { fontSize, lift } = CAPTION[kind];
  return CAPTION.gapPx - lift + CAPTION.line * fontSize;
}

/** The scale of a caption container that keeps its text at the size on screen. */
export function captionScale(scale: number): number {
  return scale > 0 ? 1 / scale : 1;
}
