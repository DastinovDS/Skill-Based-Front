import type { TextStyle, TextStyleFontWeight, TextStyleOptions } from 'pixi.js';
import { FONT } from '../theme/tokens.ts';
import { CUT, INK } from './style.ts';

/**
 * The numbers of the Engraved pieces (#847) are set in EB Garamond (`FONT.text`, self-hosted by
 * `app.css`). A PixiJS text is drawn once with whatever font is loaded then, so a style starts in a
 * plain serif while the font is still on its way and takes EB Garamond when `document.fonts` has it:
 * the family changes, so every text of the style is drawn again (ui-style 58).
 */
const PROBE = "600 12px 'EB Garamond'";
const FALLBACK = "Georgia, 'Times New Roman', serif";

function fonts(): FontFaceSet | null {
  return typeof document === 'undefined' || !('fonts' in document) ? null : document.fonts;
}

/** The family to start a piece's text with: EB Garamond if it is loaded already, else the fallback. */
export function pieceFamily(): string {
  try {
    return fonts()?.check(PROBE) === true ? FONT.text : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

/** Sets EB Garamond on `styles` once the font is loaded (at once if it is); a no-op without fonts. */
export function usePieceFont(styles: readonly TextStyle[]): void {
  const set = fonts();
  if (set === null) return;
  set.load(PROBE).then(
    () => {
      for (const style of styles) {
        if (style.fontFamily !== FONT.text) style.fontFamily = FONT.text;
      }
    },
    () => undefined,
  );
}

/** Calls `ready` once EB Garamond is loaded, if it is not there yet: baked figures are baked anew. */
export function onPieceFont(ready: () => void): void {
  const set = fonts();
  if (set === null || pieceFamily() === FONT.text) return;
  set.load(PROBE).then(ready, () => undefined);
}

/**
 * Resolves once EB Garamond is loaded, or after `ms`: the map is built after it, so a name is measured
 * and drawn in its own font at once. A font that comes later still replaces the fallback.
 */
export function pieceFontReady(ms: number): Promise<void> {
  const set = fonts();
  if (set === null || pieceFamily() === FONT.text) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const done = (): void => {
      clearTimeout(timer);
      resolve();
    };
    set.load(PROBE).then(done, done);
  });
}

/**
 * A name, a small number or a time that stands on the map itself (ui-style 99): EB Garamond in ink on a
 * dark halo `halo` px wide; 0: on a plate, without one.
 */
export function haloText(
  fontSize: number,
  halo = 3,
  fontWeight: TextStyleFontWeight = '700',
): TextStyleOptions {
  return {
    fontFamily: pieceFamily(),
    fontSize,
    fontWeight,
    fill: INK,
    padding: 3,
    ...(halo > 0 ? { stroke: { color: CUT, width: halo, join: 'round' as const } } : {}),
  };
}
