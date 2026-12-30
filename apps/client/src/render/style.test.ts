import { describe, expect, it } from 'vitest';
import {
  BADGE_DOWN,
  BADGE_UP,
  BG,
  CASING,
  ENEMY,
  INK,
  NEUTRAL_FILL,
  NEUTRAL_STROKE,
  PAPER,
  ROAD_OWN,
  roadTone,
  DARK_PLATE,
  TERRAIN_FILL,
  VP,
  WARN,
  YOU,
  otherPlayer,
  ownerColor,
  playerColours,
  sideColours,
  sideOf,
} from './style.ts';
import { PLAYER_COLOURS } from '../theme/tokens.ts';

// The pieces of the map take the Engraved pair of the tokens (#847, part 2 of #829, ui-style 57),
// the same as the interface (`src/theme/tokens.test.ts`); the dark and white of the parts not
// restyled yet stay the old ones of ui-style 6. These pin the map colours.
function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

describe('the map palette (Engraved, ui-style 57)', () => {
  it.each([
    [BG, '#0d1117'],
    [PAPER, '#f0f6fc'],
    [YOU, '#86a6ea'],
    [ENEMY, '#e5785e'],
    [NEUTRAL_STROKE, '#b3a88f'],
    [NEUTRAL_FILL, '#221e18'],
    [WARN, '#e6ab42'],
    [VP, '#e8d594'],
    [BADGE_UP, '#8cc79a'],
    [BADGE_DOWN, '#ec6654'],
    // The ink of the map: darker and warmer than the ivory of the interface (#865).
    [INK, '#ccc0a6'],
    [CASING, '#060504'],
    [DARK_PLATE, '#0e0c09'],
    [TERRAIN_FILL.plains, '#3a4630'],
    [TERRAIN_FILL.forest, '#25392b'],
    [TERRAIN_FILL.mountains, '#4a453e'],
  ])('%#: is %s', (value, expected) => {
    expect(hex(value)).toBe(expected);
  });
});

describe('sides and colours (DEC-49)', () => {
  it('without colours shows the viewing player in Lapis and the opponent in Minium, whoever that is', () => {
    expect(ownerColor(sideColours(0), 0)).toBe(YOU);
    expect(ownerColor(sideColours(0), 1)).toBe(ENEMY);
    expect(ownerColor(sideColours(1), 1)).toBe(YOU);
    expect(ownerColor(sideColours(1), 0)).toBe(ENEMY);
    expect(playerColours(1, null)).toEqual(sideColours(1));
    expect(playerColours(0, undefined)).toEqual([YOU, ENEMY]);
    expect(sideOf(1, 0)).toBe('enemy');
  });

  it('draws each player in their own colour by player id, the same for both viewers', () => {
    // Shell against Violet: the colour follows the player id, not the side of the viewer.
    for (const me of [0, 1] as const) {
      const colours = playerColours(me, ['shell', 'violet']);
      expect(hex(ownerColor(colours, 0))).toBe('#f4b4a4');
      expect(hex(ownerColor(colours, 1))).toBe('#966fd6');
    }
    expect(playerColours(0, ['minium', 'lapis'])).toEqual([ENEMY, YOU]);
    expect(otherPlayer(0)).toBe(1);
    expect(otherPlayer(1)).toBe(0);
  });

  it('keeps the six colours of the set Engraved six', () => {
    expect(
      Object.fromEntries(Object.entries(PLAYER_COLOURS).map(([id, c]) => [id, hex(c)])),
    ).toEqual({
      lapis: '#86a6ea',
      minium: '#e5785e',
      glacier: '#a6e0e8',
      shell: '#f4b4a4',
      violet: '#966fd6',
      madder: '#c8587e',
    });
  });
});

// ui-style 98.2: the tone of every colour is told from the ground without hue, at least 2:1 (one
// decimal) against the median ground beside the roads of the pool maps: plains #3e4833,
// mountains #45433e, with the darkening of the backdrop.
describe('the Inlay of an own road (#1160)', () => {
  const channels = (c: number): number[] => [c >> 16, (c >> 8) & 255, c & 255];
  const luminance = (rgb: readonly number[]): number =>
    rgb.reduce((sum, value, i) => {
      const s = value / 255;
      const linear = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      return sum + linear * ([0.2126, 0.7152, 0.0722][i] ?? 0);
    }, 0);
  const over = (under: readonly number[], color: number, alpha: number): number[] =>
    channels(color).map((value, i) => (under[i] ?? 0) * (1 - alpha) + value * alpha);

  for (const [id, color] of Object.entries(PLAYER_COLOURS)) {
    it(`tells a ${id} road from plains and mountains by its brightness`, () => {
      for (const ground of [0x3e4833, 0x45433e]) {
        const bed = over(channels(ground), ROAD_OWN.bed, ROAD_OWN.bedAlpha);
        const tone = over(bed, color, roadTone(color));
        const ratio = (luminance(tone) + 0.05) / (luminance(channels(ground)) + 0.05);
        expect(ratio).toBeGreaterThanOrEqual(1.95);
      }
    });
  }
});
