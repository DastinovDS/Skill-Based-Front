import type { PlayerColour, PlayerId, Terrain } from '../protocol.gen.ts';
import { DURATION, ENGRAVED, PLAYER_COLOURS } from '../theme/tokens.ts';
import { SOFT } from './softness.ts';

// Visual constants of the map. Sizes are in world units (docs/design/map-format.md): cities are
// about 100 units apart on MVP maps (100 units = 3 s of travel), so these sizes do not depend on
// the map. State is never shown by colour alone (AGENTS.md §7.4): see the comments below.

// --- Palette (docs/design/ui-style.md, section 6): the only place with map colours ---------------
// The pieces of the map (helmets, cities, marks) take the colour of their owner's player id
// (`PlayerColours`, DEC-49, #906): each player in the colour they chose (`PLAYER_COLOURS` of
// `theme/tokens.ts`). `YOU` and `ENEMY` are today's pair (the viewer Lapis, the opponent Minium),
// the look of a match or replay without colours (`sideColours`).
// `BG` and `PAPER` stay the old dark and white of the parts not restyled yet (roads, arrows, plates).

export const BG = 0x0d1117;
export const PAPER = 0xf0f6fc;
export const YOU = ENGRAVED.own;
export const ENEMY = ENGRAVED.enemy;
export const NEUTRAL_STROKE = ENGRAVED.neutral;
export const NEUTRAL_FILL = ENGRAVED.neutralFill;
export const WARN = ENGRAVED.warn;
export const VP = ENGRAVED.vp;
/**
 * The two colours of the advantage and disadvantage badges (#791, variant 8 "Chevrons" of #776):
 * green chevrons up, red chevrons down. Never alone: the direction of the chevrons tells them
 * apart (and in grey), and a dark outline gives at least 3:1 on every terrain (ui-style 6, 32).
 */
export const BADGE_UP = ENGRAVED.up;
export const BADGE_DOWN = ENGRAVED.down;

/**
 * The Engraved material of the pieces (ui-style 52 III to 57): ivory `INK` lines on a dark `CASING`
 * round every coloured mark, the `DARK_PLATE` of a dome or a city with units in it, and the `CUT`
 * into the stone under a ring. The ink is darker and warmer than the token's ivory (`SOFT.ink`,
 * #865).
 */
export const INK = SOFT.ink;
export const CASING = ENGRAVED.casing;
export const DARK_PLATE = ENGRAVED.plate;
export const CUT = 0x050403;

export const CANVAS_BACKGROUND = BG;

export const TERRAIN_FILL: Readonly<Record<Terrain, number>> = {
  plains: 0x3a4630,
  forest: 0x25392b,
  mountains: 0x4a453e,
};
/**
 * The ground of the terrain map mode (#429, "Patterns"): a flat colour per area plus a mark that
 * stays different in grey scale (dots, firs, hatching: `patternLayout.ts`), drawn in the map
 * background colour over it.
 */
export const PATTERN_GROUND = {
  floor: 0x10151c,
  /** The water of a map with a geography (DEC-36): the sea, the lakes and the rivers, flat. */
  water: 0x2a4a60,
  alpha: 0.92,
  fill: { plains: 0x7c9456, forest: 0x1f5a47, mountains: 0x6b6d75 } satisfies Record<
    Terrain,
    number
  >,
  dot: { radius: 1.5, alpha: 0.4 },
  fir: { width: 1.5, alpha: 0.5, halfWidth: 4, up: 4, down: 3 },
  hatch: { width: 2, alpha: 0.42 },
} as const;
/** The flat water of a map with a geography whose background did not load (DEC-36): W4's blue. */
export const WATER_FLAT = 0x345c74;
/** The baked background (or the flat terrain colours) is darkened by this (9.1). */
export const BACKDROP_DIM = { color: BG, alpha: 0.18 } as const;
export const CELL_BORDER = { width: 1, color: BG, alpha: 0.5 } as const;
export const MAP_BORDER = { width: 2, color: 0x484f58 } as const;

// --- Sides and colours: each player in their colour (DEC-49) -------------------------------------
// The side (own or the opponent's) is told by shape (the helmet's facing, the hatch direction, the
// enemy city's inner rings), never by the colour alone (AGENTS.md 7.4): the colour belongs to the
// player id, the shape to the viewer.
export type Side = 'you' | 'enemy';

/** Which side `owner` is for the player `me`. */
export function sideOf(me: PlayerId, owner: PlayerId): Side {
  return owner === me ? 'you' : 'enemy';
}

/** The colours of the two players by player id (0xRRGGBB): `[player 0, player 1]`. */
export type PlayerColours = readonly [number, number];

/** The colour ids of the two players by player id, as `welcome.colours` and a replay header give them. */
export type ColourIds = readonly [PlayerColour, PlayerColour];

/** Today's look, for a match or replay without colours: the viewer `me` Lapis, the opponent Minium. */
export function sideColours(me: PlayerId): PlayerColours {
  return me === 0 ? [YOU, ENEMY] : [ENEMY, YOU];
}

/** The colours of the players by id; without ids (an old replay), today's look for `me`. */
export function playerColours(me: PlayerId, ids: ColourIds | null | undefined): PlayerColours {
  return ids == null ? sideColours(me) : [PLAYER_COLOURS[ids[0]], PLAYER_COLOURS[ids[1]]];
}

/** The colour of `owner`'s pieces. */
export function ownerColor(colours: PlayerColours, owner: PlayerId): number {
  return colours[owner];
}

/** The other player. */
export function otherPlayer(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

// Territory: the Border band and the engraved border lines of `engraving.ts` (#842); no flat tint.

// --- Shading BL1-1 "Restrained" (ui-style 26.3, #347) ------------------------------------------------
// Objects (cities, group helmets, badges) are baked into textures once
// (`bake.ts`) with a vertical fill gradient (the top lightened, the bottom darkened), a soft shadow
// a little below and, on an owned object, a light rim at the top. The shadow is made of a few
// stacked outlines (no blur filter): its size and strength follow the mockup (`map-style-2.html`,
// "Restrained": 1.5 px down, a blur of about 1, half opaque).

/** The fill gradient of a shaded shape: this share to white at the top, to black at the bottom. */
export const SHADE = { light: 0.16, dark: 0.14 } as const;
/**
 * The soft shadow: `dy` px down, built of outlines `grow` px wider than the shape (the widest
 * first), each at `alpha`; stacked they give a half opaque core and a soft edge of about 1.6 px.
 */
export const SHADOW = {
  dy: 1.5,
  layers: [
    { grow: 1.6, alpha: 0.14 },
    { grow: 0.8, alpha: 0.2 },
    { grow: 0, alpha: 0.28 },
  ],
} as const;
/** The room a baked sprite keeps around its shape for the shadow (world units). */
export const BAKE_MARGIN = 4;

// --- Terrain stamps (9.2): dark "ink" stamps on the cell of a city ------------------------------
export interface StampSpec {
  /** Grid step in world units. */
  readonly cell: { readonly width: number; readonly height: number };
  /** Ink opacity of the stamp. */
  readonly alpha: number;
}
export const STAMPS: Readonly<Record<Terrain, StampSpec>> = {
  forest: { cell: { width: 34, height: 30 }, alpha: 0.4 },
  mountains: { cell: { width: 52, height: 40 }, alpha: 0.46 },
  plains: { cell: { width: 30, height: 26 }, alpha: 0.28 },
};
/** A stamp keeps this far from a city centre and from a road axis (world units). */
export const STAMP_CITY_CLEARANCE = 30;
export const STAMP_ROAD_CLEARANCE = 12;
/** The snow cap of a mountain stamp. */
export const SNOW_ALPHA = 0.45;

// --- Roads: a lane (ui-style 26, R1 "Lanes", #345) -----------------------------------------------
// A road reads without colour. An own (internal) road is
// whole, an inlay of one deep tone of the owner's colour between two dark edges; a buffer road (the ends have different
// owners, or one of them none) has dashed grey lanes on a dark casing and no band; a half in fog
// has a dotted lane. Nothing here is animated.
export const ROAD_LANE = { width: 2 } as const;
/**
 * A road between two cities of one owner, the Inlay (#1160, ui-style 98.2): a dark bed `bedWidth`
 * wide, and over its middle one tone of the owner's colour, `width` wide. No light line in it.
 */
export const ROAD_OWN = {
  bed: BG,
  bedAlpha: 0.75,
  bedWidth: 6.4,
  width: 3.4,
  alpha: 0.62,
} as const;
/**
 * The colours that are darker than the ground at `ROAD_OWN.alpha` take more of themselves: the tone
 * of every colour has at least 2:1 against plains and mountains, so the road is told without hue.
 */
const ROAD_TONES: Readonly<Record<number, number>> = {
  [PLAYER_COLOURS.minium]: 0.7,
  [PLAYER_COLOURS.violet]: 0.83,
  [PLAYER_COLOURS.madder]: 0.88,
};
/** The opacity of the tone of an own road of a player in `color`. */
export function roadTone(color: number): number {
  return ROAD_TONES[color] ?? ROAD_OWN.alpha;
}
/** A buffer road: dashed lanes, a dark casing and no band of an owner. */
export const ROAD_BUFFER = {
  lane: 0xaab2bd,
  laneAlpha: 0.95 * SOFT.line,
  dash: 7,
  gap: 5,
  casingAlpha: 0.4,
  casing: 3.6,
} as const;
/** A half of a road in fog: dotted lanes (the veil of the fog over the cell carries the state too). */
export const ROAD_FOG = {
  lane: 0xaab2bd,
  laneAlpha: 0.75 * SOFT.line,
  dash: 1.5,
  gap: 4.5,
  casingAlpha: 0.3,
  casing: 3,
} as const;
// --- Cities (9.4) -------------------------------------------------------------------------------
/** Radius when the capacity is not known (a map without a snapshot). */
export const NODE_RADIUS = 14;
export const CAPITAL_RADIUS = 17;

/** The edge of a place runs `EDGE_GAP` outside its body; a helmet stays `HELMET_CLEAR` inside that. */
export const EDGE_GAP = 7;
export const HELMET_CLEAR = 4;
/**
 * A province (DEC-23, PB "Pale dot", #431, ui-style 35): a small solid dot of `dot` radius in a pale
 * tint of the owner (`lighten` of the owner's colour, no dark plate, so no centre that reads as a
 * target), a thin darker outline (`outline.darken`) and a dark casing; its edge
 * (`ringRadius(radius)`) is thinner than a city's. The opponent's dot has a second
 * thin light ring `enemy.inset` outside it, so the side reads without the hue; nobody's is a paler,
 * see-through grey dot with a dashed outline. No gradient, no rim, no star, no warehouse, no VP.
 */
export const PROVINCE = {
  /**
   * The radius the edge and the label are laid out by (A6 "Larger province", #949: 9 until
   * then): the edge stands 20 out, so a small group's helmet keeps about its size inside it.
   */
  radius: 13,
  dot: 6.5,
  casing: { inset: 1.6, width: 2, alpha: 0.55 },
  /** How far the owner's colour is moved to white; nobody's is paler still and see-through. */
  tint: { owned: 0.5, neutral: 0.25, neutralAlpha: 0.6 },
  outline: { width: 1.4, darken: 0.15 },
  neutralOutline: { width: 1.3, dash: 2.6, gap: 2 },
  enemy: { inset: 3.4, width: 1.1, alpha: 0.95 },
} as const;
// --- Units on the map (9.5): helmets (#784) ----------------------------------------------------------
// A group is a helmet (`units/helmet.ts`): own Rim facing right, the opponent's Cut facing left. Its
// size steps with the number of units; the share of charged units fills the dome from the bottom
// (`charged / units` of its height), so the charge reads as a level. An opponent without numbers
// and a memory are dashed with "?".

export const PLATE_FILL = 0x161b22;
export const GLYPH_COLOR = PAPER;
export const COUNT_FONT_SIZE = 10;

/**
 * The size step of a unit token by the number of units (1-3, 4-7, 8-15, 16+; unknown:
 * `UNIT_SIDE_UNKNOWN`): the helmet is `HELMET_SCALE` times this wide; it also sets the minimum size
 * on screen and the hit area.
 */
export const UNIT_SIDES = [24, 30, 36, 42] as const;
export const UNIT_SIDE_UNKNOWN = 30;
/**
 * A helmet in a city (#784) is this share of the one on a road: with its strap it stays inside the
 * edge (the mockup of #775 took 8% off too).
 */
export const HELMET_INSIDE = 0.92;
/** On screen a unit's size step is at least this wide, and a click hits at least this wide (CSS px). */
export const UNIT_MIN_SIDE_PX = 20;
export const UNIT_MIN_HIT_PX = 28;
/** The room kept under a helmet on a road where two pieces stand apart, world units. */
export const UNIT_LABEL = { height: 13, gap: 3 } as const;
/**
 * The chevron badges (#791, ui-style 32): `size` is the side of the bonus chevron of a
 * plan in world units. Up to `maxStrokes` chevrons tell the count by strokes; above it one chevron
 * and the number, up to `maxCount`, then "9+": the keys of the baked badges stay bounded
 * (2 directions x 10 counts x 2 sizes = 40).
 */
export const BADGE = {
  size: 11,
  maxStrokes: 3,
  maxCount: 9,
  /** The stroke of a chevron, a share of the size; the dark outline is this much wider (units). */
  stroke: 0.3,
  outline: 2.6,
  /** The number beside one chevron: its font size (a share of the size, at least `minFont`). */
  font: 1.05,
  minFont: 9,
} as const;
// --- The Engraved pieces (#847, part 2 of #829; ui-style 52 III to 57) ------------------------------
// Line and hatching on the dark plate, every coloured mark on a dark casing, no shadow and no glow;
// a charge is solid against hatched or hollow, so the state reads in grey. World units at 100 %.
// Mockup: docs/design/mockups/in-game-style-r5.html, the Combined view.

/**
 * A city (`cityBody`): the disc on a `cut` that reaches `grow` past it, an ink `rim` outside it, a
 * faint dark `inner` cut inside an owned one and the enemy's two ink rings (the side without the
 * hue); a neutral one is hatched in its grey. A city with units in it is the dark plate (the helmet
 * stands on it); the capital star is dark with an ink edge when the city is empty.
 */
export const CITY_ENGRAVED = {
  cut: { grow: 3.2, alpha: 0.85 },
  rim: { grow: 1.6, width: 1.1 },
  inner: { inset: 1.2, width: 0.8, alpha: 0.6 },
  enemy: { insets: [4.4, 6.4], width: 0.9 },
  neutralHatch: { pitch: 2.6, width: 0.7, alpha: 0.7 },
  star: { outer: 0.6, inner: 0.27, width: 1.2 },
} as const;
/** A province (`provinceAt`): a dark disc, the owner's dot with an ink ring, the enemy's outer ring. */
export const PROVINCE_ENGRAVED = {
  plate: 8,
  dot: 6.4,
  rim: { radius: 7.6, width: 0.9 },
  enemy: { radius: 10, width: 0.8 },
  neutral: { radius: 6, width: 0.9, dot: 1.5 },
} as const;
/**
 * A charge (Lozenges, 57u): a square turned 45 degrees on its own casing (`casing` across), filled in
 * the side's colour (`fill`) or hollow (the dark plate with an ink square `hollow` across). The
 * prices of the HUD are a row of them `pitch` apart, set in threes past four (`groupGap`); the store of
 * a place is `STORE`.
 */
export const LOZENGE = {
  casing: 8.2,
  fill: 5.8,
  hollow: 4.7,
  line: 0.9,
  lineAlpha: 0.92,
  pitch: 8.8,
  groupGap: 3.5,
} as const;
// --- A place without the capacity ring (ui-style 93, G "Foot", #1107) ---------------------------------
// Everything in CSS px: the signs of a place keep a least size on the screen (`placeLayout.ts`).

/** How long a name or a figure takes to come or go when its setting or the pointer changes, ms. */
export const SIGN_FADE_MS = 160;

/**
 * The edge of a place: own one firm line (`own` wide), the opponent's two thin ones `apart`, nobody's
 * one thin one in grey, on a dark ground that reaches `casing` past them. The lines grow with the
 * zoom up to `grow.most`. `step`: the room kept for the helmet at its least size; the edge steps out
 * by at most `most`.
 */
export const PLACE_EDGE = {
  city: { own: 2.4, enemy: 1.3, nobody: 1.6, apart: 3 },
  province: { own: 1.4, enemy: 0.9, nobody: 1.1, apart: 2.4 },
  enemyOut: 0.8,
  grow: { most: 1.35 },
  casing: 1.8,
  casingAlpha: 0.86,
  step: { room: { least: 5.2, base: 2.8, grow: 2.8, air: 0.5 }, most: 3 },
} as const;
/** The figure at the foot of a place ("5/8"): EB Garamond 700 on a dark plate standing in the edge. */
export const FIGURE = {
  size: 16,
  pad: 4,
  drop: 1,
  sink: 0.4,
  under: 3,
  radius: 3,
  alpha: 0.9,
} as const;
/**
 * The store: a row of charges `h` px from the middle to a corner (`least`, or `base + grow * zoom`),
 * `apart` px apart, `air` more after every three past four, on one dark ground `casing` wider. A
 * charge is solid in the owner's colour, a place without one dark in an ivory edge; the first empty
 * place of units that wait for a charge is amber with a `!`.
 */
export const STORE = {
  least: 5,
  base: 2.8,
  grow: 2.2,
  apart: 1.6,
  air: 3,
  over: 2.2,
  casing: 3.2,
  charge: 0.4,
  empty: { inset: 0.6, line: 1.3 },
  short: { grow: 0.2, line: 1.5 },
  hungry: { grow: 0.2, line: 1.4 },
} as const;
/**
 * The signs on the edge: the laurel of the victory points and the star of a capital at the upper right,
 * the shield of the ground at the upper left (sizes `least` far out, `at1` at the normal zoom, `out`
 * of the edge), a block per unit over the capacity at the left (`surplus`), the torn link of a hungry
 * place beside its store.
 */
export const SIGN = {
  /** A sign with its middle on the edge keeps this far from the number of the helmet, far zoom or not. */
  clear: 8,
  laurel: { least: 9.4, at1: 10.6, out: 0.42 },
  star: { least: 7.4, at1: 8, out: 1 },
  shield: { least: 7, at1: 7.6, out: 0.36, max: 2 },
  surplus: {
    least: 5.6,
    base: 3,
    grow: 2.8,
    apart: 1.8,
    turn: 1.6,
    wide: 11,
    low: 0.36,
    gap: 1.1,
    casing: 1.8,
    casingAlpha: 0.92,
    rim: 1.2,
  },
  link: { size: 0.86 },
} as const;
/**
 * The helmet (`helmet`, engraved): a dark casing (`casing`, thicker by `inside` in a city) under the
 * dome and the strap, the dome solid in the side's colour up to the charge behind an ink `edge`, the
 * strap and the brim as ink lines `gear` of their width. Without a charge (`spent`, Soft, #1077): that
 * share of the colour in the dark plate as the `ground`, rules of a larger share `width` wide and
 * `pitch` apart at the width of a small helmet, the outline (`edge`) and the strap (`gear`) in the colour.
 * A helmet without numbers or a memory: the dome on a see-through plate, its outline `beads` of
 * `radius`, the strap pale (`pale` toward white).
 */
export const HELMET_ENGRAVED = {
  casing: 6,
  inside: 1.6,
  gear: 0.55,
  edge: 1.25,
  spent: { ground: 0.2, rule: 0.45, width: 1.4, pitch: 4, edge: 1.7, gear: 1.15 },
  bead: { count: 44, radius: 1.05 },
  pale: 0.3,
  unknownPlate: 0.85,
  /** The number in the dome (`UNIT_NUMBER`) and the "?" at the normal zoom, EB Garamond. */
  font: 12.5,
  question: 15,
} as const;
/**
 * The number of units in the helmet (#1156, B "Two inks", ui-style 97), CSS px of the font. It grows with
 * the helmet and is never under `least` on the screen, a range on a road never over it. When every unit is
 * charged it is cut dark into the charge, else it is ink on a dark halo (`halo` of the font, at least
 * `haloLeast`). It is baked at the sizes of `baked` and scaled between them.
 */
export const UNIT_NUMBER = {
  least: { count: 16.5, question: 17, range: 13 },
  /** A range is this much smaller than a count, and in the dome at most this much of the helmet's width. */
  range: { size: 0.8, wide: 1.1 },
  weight: { ink: '700', cut: '800' },
  halo: 0.22,
  haloLeast: 3,
  /** The digits of EB Garamond stand a little under the middle of their line. */
  lift: 0.03,
  baked: [10.5, 13, 16.5, 20, 25, 32, 40],
} as const;
/**
 * The least width of a drawn helmet, CSS px, in a place and on a road: that of a small group, so a big
 * group, pressed into its place, is never narrower.
 */
export const HELMET_LEAST = { inside: 24.6, road: 26.8 } as const;
/**
 * The barracks and the factory of a city on the map (#1065, C "Title", ui-style 79 and 82): the city
 * radial menu's own icons (`theme/cutIcons.ts`, on a `box`-unit box), `size` css px at every zoom,
 * `gap` px from the name of the city. A building stands `lift` px off the middle line of the name
 * (`nameMiddle` under the top of its text), `edge` of the box clear of its seat. Two names count as
 * one line up to `line` px apart; `slot` is the width kept for a building at work, `pairGap` the air
 * between two at one end (`buildingLayout.ts`). `body`: its material, the helmet's: the side's colour
 * on a dark casing with a fine ink edge, dark openings; own under level rules that close up towards
 * the ground, the opponent's under rules at 45 degrees with an inner contour. In px of the icon box.
 *
 * The numbers of the corner ticks are for an icon of `ref` px.
 */
export const BUILDING = {
  box: 26,
  size: 20,
  ref: 16,
  gap: 4,
  edge: 1.6,
  nameMiddle: 7.7,
  lift: -1.2,
  line: 26,
  slot: 25,
  pairGap: 2,
  body: {
    casing: 5,
    casingAlpha: 0.92,
    edge: 1.15,
    opening: { width: 1.9, alpha: 0.95 },
    own: { first: 1.1, step: 1.7, open: 0.09, width: 0.5, alpha: 0.32 },
    enemy: { pitch: 2.3, width: 0.72, alpha: 0.5 },
    inner: { width: 0.8, alpha: 0.9 },
    flag: { pole: 1.4, casing: 0.7, line: 0.8 },
  },
  /** Half the drawn extent of an icon, casing included, as a share of its box. */
  half: 0.44,
} as const;
/**
 * A snapshot further on than this (seconds) from the last one drawn, or an earlier one, is a jump (a
 * replay scrubbed, a reconnect): its captures do not flood and no build is seen to end or to stop.
 */
export const JUMP_STEP_S = 2;
/**
 * The payment of a build (57k, #872): a charge flies `flightMs` from the warehouse or the group to
 * its lozenge over the roof on an arc `lift` high, the charges of one `build_paid` `staggerMs`
 * apart; landed, the lozenge pops by `pop` over `popMs`. Paid in full, the lozenges run into the
 * building together over `run.ms`, shrinking by `run.shrink` and fading as the hammer comes.
 */
export const BUILD_PAY = {
  flightMs: 450,
  lift: 12,
  staggerMs: 150,
  popMs: 220,
  pop: 0.3,
  run: { ms: DURATION.buildRun, shrink: 0.4 },
} as const;
/**
 * A build at work (#1078, C "Hammer", ui-style 82; mockup `build-by-name.html`), css px. The
 * building is `size` px while it is built (it grows outward and up from its seat): dark, its edge in
 * ink (`edge`, `opening`: the door and the windows of one that waits), ruled with the `hatch` of
 * "still to come" once its time runs, the wall solid up to an ivory line `head` wide (px of the icon box).
 *
 * `charges`: the owed charges in a row over the roof, lozenges `side` across, `pitch` apart, the
 * middle one `over` px above the ground line and the others `arc` px lower per square of the
 * distance; the row moves outward by at most `clear.most` px to keep `clear.air` off the store row
 * of its city, and `clear.apart` off the row of the other building of the same end. `due`: the dot in
 * the next charge due, breathing by the match clock.
 *
 * `beatMs`: a stroke of the hammer; its phases are shares of the beat (`strike`): the head lies on the
 * work until `rest`, is lifted until `lifted`, falls from `falls`, and turns from `down` by `swing`
 * radians; the wall takes `rise` to grow by its course and the sparks last `sparks`. `hand`: the end
 * of the handle from the place it hits (outward, up).
 *
 * `finish`: the building goes back to its usual size over `shrinkMs` under an ivory flash (`flash`,
 * `flashMs`) and the burst of the last stroke (`burstMs`). `stop`: a build a capture ends turns
 * `color`, sinks by `sink` and fades over `ms` (`still`: how far gone it stands under "less motion").
 * `inkInMs`: the opponent's view turning a building on (DEC-31).
 */
export const BUILD_WORK = {
  size: 25,
  edge: 1.35,
  opening: { width: 1.1, alpha: 0.62 },
  hatch: { pitch: 3.1, width: 1.05, alpha: 0.8 },
  head: 1.7,
  charges: {
    side: 6,
    pitch: 8.9,
    over: { barracks: 26.5, factory: 24.5 },
    arc: 1.1,
    pad: 1.5,
    clear: { air: 4, most: 11, apart: 1 },
    due: { side: 0.42, low: 0.25, high: 0.85, still: 0.55, periodMs: 1800 },
  },
  beatMs: 1000,
  strike: { rest: 0.1, lifted: 0.72, falls: 0.86, rise: 0.18, sparks: 0.22 },
  hammer: { hand: { x: 13.2, y: 3.6 }, down: 0.02, swing: 0.5, still: 0.85 },
  finish: { shrinkMs: 300, flash: 0.85, flashMs: 450, burstMs: 500 },
  stop: { ms: 600, sink: 5, color: 0x8d8676, still: 0.4 },
  inkInMs: 400,
} as const;
/**
 * The corner ticks round a building just finished (#972, V12, the B6 ticks of #949): four ivory L
 * ticks for `holdMs`, fading over `fadeMs`, `gap` clear of the icon's drawn extent, growing in from
 * `grow` outside over `growMs` (not under "less motion"). The arm, the gap, the growth and the
 * widths are for the 16 px icon (`BUILDING.ref`) and scale with a larger one.
 */
export const BUILD_TICKS = {
  holdMs: 3000,
  fadeMs: 300,
  gap: 2,
  grow: 3,
  growMs: 180,
  arm: { min: 3.4, share: 0.24 },
  casing: { width: 3.4, alpha: 0.95 },
  ink: { width: 1.3 },
} as const;
/**
 * The recruit stack over a city (#1084, ui-style 87): the unit under way in front, the queued ones on
 * steps behind it. CSS px at the normal zoom; times in ticks (10 a second).
 *
 * `size`: the width of every helmet; it grows with the zoom by `grow`, less than the map does. The stack
 * stands `gap` px off the edge; the next helmet is `step` of a width aside and up. A queued helmet has a
 * dark `blank` inside and a `dots` outline. The unit under way comes together from three real `parts`:
 * the brim with its strap from the side, the lining (`lining` of the shell) and the shell from above; the
 * shares are of the second of a part. The part under way is `light` until it lies in its place.
 *
 * `fight`: nothing is made while the city fights: a row of smaller helmets at the edge, `stone` instead
 * of the colour, two bars at its end; for an attack over its side it moves `aside` along the edge.
 * `full`: a made unit without room is amber before a barrier and asks `nudge.times` to be let in.
 */
export const RECRUIT = {
  size: 27,
  grow: { power: 0.42, least: 0.84, most: 1.3 },
  gap: { at1: 8.5, least: 0.62, most: 1.7 },
  /** The room a helmet keeps for its casing. */
  pad: 3,
  step: { x: 0.44, y: 0.28 },
  light: 0xfffaf0,
  blank: { inside: 0x14120f, casing: 0.8 },
  dots: { dash: 2.3, space: 1.9, width: 1.1, queued: 0.75 },
  lining: 0.72,
  parts: {
    count: 3,
    seen: [0.02, 0.22],
    dark: [0.9, 1.3],
    brim: { x: 12, y: -1.44, moves: [0.2, 0.65] },
    strap: { turn: (-95 * Math.PI) / 180, moves: [0.4, 0.9] },
    lining: { y: -7.8, moves: [0.3, 0.9] },
    shell: { y: -10.2, moves: [0.3, 0.92] },
  },
  fight: {
    size: 22,
    step: 0.59,
    gap: 2,
    stone: { color: 0xc4bba6, share: 0.85, lift: 0.2 },
    dots: { front: 1, queued: 0.5 },
    aside: { over: 16, beside: 5 },
    bars: { off: 8, apart: 2.6, half: 4, width: 2.2, casing: 5.4 },
  },
  full: {
    bar: { width: 4.4, air: 2, casing: 1.6, share: 0.42 },
    apart: 6,
    nudge: { by: 2.5, ticks: 10, times: 3 },
  },
  /** A made unit goes into the city, or round its edge to the road of its rally point. */
  enter: { ticks: 6, fades: 0.86 },
  walk: { ticks: 11, clear: 12 },
  /** The next one comes forward; one more, one less; the stack shrinks and comes back; the city is lost. */
  slide: 3.5,
  join: { ticks: 2.5, by: 8 },
  leave: { ticks: 3, by: 9 },
  shrink: 3.5,
  lost: { ticks: 6, sinks: 8 },
  /** The mark of a walk the CP do not pay, beside the front helmet. */
  short: { size: 13, x: 9, y: -4 },
  /** The door of a barracks at work, and the light round it (radius, alpha), px of the icon box. */
  door: {
    color: 0xfff3d6,
    alpha: 0.9,
    glow: [
      [7.5, 0.1],
      [5.5, 0.16],
    ],
  },
} as const;
/**
 * Fine rings (55p): every city highlight on one weight system, a 1 px ink line on a 2.6 px casing at
 * `R + 5`, `R + 8` and `R + 11` from the edge `R` of a place (`ringRadius`). Selected: two rings over a dark band and
 * four lozenges; a reachable target: a ring of `ticks` ticks; one reachable only after a split: a
 * dashed amber ring. A hovered city has no ring (owner 2026-11-10, #928). The strokes of a target stay
 * open at the foot, `foot` radians to each side of straight down: the name and the figure stand there
 * (#1107).
 */
export const FINE_RING = {
  r1: 5,
  r2: 8,
  r3: 11,
  ink: 1,
  casing: 2.6,
  select: { band: 3.6, outer: 1.4, lozenge: 3.4, lozengeCasing: 1.1 },
  target: { ticks: 16, short: 2.6, long: 4.6, every: 4, casing: 2.4 },
  foot: 0.6,
} as const;
/**
 * The corner ticks of a selected group (B6, #949; mockup `node-piece.html`): four ivory L-shaped
 * ticks `arm` long at the corners of the box round the helmet as drawn (`gap` clear of it, casing
 * and strap included), inside the plate, on a dark casing `casing` wide; a hovered group gets two
 * (top left and bottom right), a little fainter. They come in over `ms`, growing in from `grow`
 * outside (not under "less motion").
 */
export const CORNER_TICKS = {
  gap: 2,
  arm: 6.2,
  casing: { width: 4.4, alpha: 0.95 },
  ink: { width: 1.7, select: 1, hover: 0.85 },
  grow: 3,
  ms: 180,
} as const;

/**
 * A packet of the automatic supply, Engraved (#858; mockup `packet`): a square of the owner's colour
 * on a dark casing (`casing` wide), an ivory outline at `outline`, turned along its road. An opponent one (a replay shows both) has a
 * dark centre.
 */
export const PACKET_SIDE = 6;
export const PACKET_ENGRAVED = { casing: 9.2, outline: 8, ink: 0.8 } as const;
/** Inside this distance past a city rim a packet shrinks and fades into the city icon. */
export const PACKET_FADE_MARGIN = 8;
export const PACKET_MIN_SCALE = 0.3;

// --- Fog of war (CLI-05, #61) -------------------------------------------------------------------
// A hidden area is the Ruled veil of `engraving.ts` (#842). What is not known of a place is carried
// by the dotted half of a road (`ROAD_FOG`, a road never seen too), the memory ghosts and the tick at
// the border point.

/** Opacity of a fresh memory ghost (the marker of what was last seen in a hidden place). */
export const GHOST_ALPHA = 0.6;
/** Ghosts fade linearly from `GHOST_FADE_START_S` to nothing at `GHOST_HIDE_S` seconds after the sighting (9.8). */
export const GHOST_FADE_START_S = 60;
export const GHOST_HIDE_S = 120;
export const GHOST_AGE_FONT_SIZE = 10;
export const GHOST_AGE_STROKE = { color: BG, width: 3, join: 'round' } as const;

// --- Selection and orders (CLI-06, #62) --------------------------------------------------------
// The selection is a white outline on a dark one, so it reads on any terrain and any owner.

// The group order and the recruit rally point (DEC-48, #896; mockup `group-order.html`): the look the
// owner chose (item K8): A1 frames and box, A2 numbered seals, B1 one hourglass seal, C3 the
// hourglass beside a waiting helmet, D2 hatched ribbons while E is held, E3 the muster ring. Sizes in
// world units; the seals, the discs and their text keep their size on screen (`badgeScale`), the
// rings and the box are drawn round the map.
export const GROUP_ORDER = {
  /** A2: the lozenge seal at the top left of a selected helmet with its place in the selection. */
  seal: { half: 7, casing: 1.6, ink: 1, fontSize: 12, dx: -0.56, dy: -0.44 },
  /** A1: the box: a faint paper ground, a dark band, an ink hairline either side, lozenge corners. */
  box: { fill: 0.06, band: 6.2, bandAlpha: 0.85, ink: 1, inner: 0.55, offset: 1.6, corner: 5 },
  /**
   * B1: the hourglass seal over the target: a disc `lift` above the ring on a leader, the seconds to
   * the arrival on its left, a lozenge per member under it (filled: on the way; a rally: merged), the
   * price on its right before the click.
   */
  arrival: {
    disc: 17,
    lift: 40,
    hourglass: 20,
    lozenge: 6.4,
    lozengeGap: 12,
    lozengeY: 27,
    textGap: 27,
    fontSize: 15,
    price: { height: 22, padding: 8, gap: 5, fontSize: 14, mark: 13, offset: 30 },
  },
  /** C3: the hourglass disc beside a waiting helmet, the seconds after it. */
  wait: { disc: 13, hourglass: 16, gap: 8, textGap: 18, fontSize: 14 },
  /** The disc of B1 and C3 (the travel time's, #627): a casing, a dark plate, a paper rim. */
  disc: { casing: 1.6, fillAlpha: 0.94, rim: 1, rimAlpha: 0.75 },
  /** E3: the muster ring round the point, four arcs; a disc with the recruit helmet on top. */
  muster: {
    gap: 13,
    arcs: 4,
    arc: 1.0,
    casing: 5.4,
    width: 2.6,
    disc: 13,
    helmet: 17,
    chevron: { gap: 12, length: 14, width: 7 },
    /** The ring a rally point pick shows at the node under the pointer. */
    pickAlpha: 0.55,
  },
} as const;
/**
 * Nodes the selected group can go to (DEC-20): a thin solid ring (own colour); nodes it can
 * reach only after a split: a dashed warning ring. Solid against dashed, not only colour.
 */
export const REACH_RING = { gap: 12, width: 2, alpha: 0.8, dash: 5 } as const;
/**
 * The travel time of a move order (#432; E4 "Hourglass", #627): a dark disc with the hourglass glyph
 * beside the road in the middle of the route, the seconds on the far side of the disc from the road.
 * The size is in world units and is scaled to stay as big on screen (`badgeScale`: 13 px of text is
 * still 13 px at a 60% map scale). The seconds are text and the hourglass is a shape: the mark never
 * rests on colour.
 */
export const ETA_FONT_SIZE = 13;
export const ETA_MARK = {
  /** The disc: dark fill, a thin paper rim. */
  radius: 17,
  fillAlpha: 0.9,
  rim: { width: 1, alpha: 0.6 },
  /** The hourglass glyph (a 96 px SpriteCook texture) drawn this wide. */
  glyph: 24,
  /** The seconds start this far from the centre of the disc (past its rim). */
  textOffset: 22,
  /** The disc stands this far off the road (past the half width of the widest road). */
  /** The disc keeps this far from the axis of the road (half the width of a road with its casing, and a margin). */
  roadGap: 11.5,
  /** A city on the way is cleared by this much more than its ring: its VP badge sits above it. */
  badgeClear: 14,
} as const;
/**
 * The bonus counter over the target of a planned order while E is held (#793, DEC-48): a dark pill with
 * an own-coloured rim just above the target city's ring; the green chevron of a bonus (#797,
 * the badge's), the bonus as text ("+3") and the gathering time it implies. Sized in world units and
 * scaled like the travel time (`badgeScale`). Shape and text carry it, never colour alone.
 */
export const BONUS_MARK = {
  height: 28,
  padding: 9,
  gap: 6,
  /** The size of the chevron of a bonus (the badge's units, `drawBonusChevron`). */
  chevron: 12,
  fontSize: 16,
  fillAlpha: 0.92,
  rim: { width: 2, alpha: 1 },
  /** The pill's lower edge stands this far above the reach ring of the city. */
  lift: 2,
} as const;
/** An order sent and not yet seen in a snapshot: dashed, see-through. */
export const ORDER_GHOST_ALPHA = 0.85;
// --- Fight, bounce, capture (9.9) ----------------------------------------------------------------
/**
 * The capture of a node: "Fitted" (#819, round 2 of the mockup city-capture.html, the owner's choice of
 * 2026-11-08), in the Engraved look (#856, mockup `in-game-style-r5.html`, `drawFloodFront`). The new
 * owner's border band is revealed from the city in the shape of its own area and reaches the whole border
 * at once in `ms` (ease-out quad); `feather` is the soft edge of the front as a share of the way from the
 * city to the border. There is no fill: since #842 the map has no territory tint, the band is the owner's
 * mark (the owner's choice for the capture, #856). The front itself is engraved (`rim`): a `line` px
 * hairline of the owner's colour on a dark casing `casing` px either side, and an ink line `ink` px wide
 * `behind` it (field units) at `inkAlpha`, fading in and out over `in` and `out` of the flood. The roads
 * of the city switch as the front runs out along them (`roads`), and what is left outside the area
 * switches in `clean` (ms). The city flips in `cityMs`, and a `ring` of the owner's colour on a casing
 * leaves it: `from` world units outside the edge, growing `grow` more over `ms`. No flash: the
 * Engraved style has no light (`flash.alpha` 0). An enemy capture is calmer: the rim and the ring at
 * `calm`. "Less motion": a cross-fade of `reducedMs`, no travel, no ring.
 */
export const CAPTURE = {
  ms: 1000,
  feather: 0.06,
  clean: { from: 860, to: 1120 },
  roads: { reach: 1.15, feather: 0.15 },
  rim: {
    line: 1.2,
    casing: 1,
    casingAlpha: 0.8,
    ink: 0.8,
    inkAlpha: 0.6,
    behind: 0.05,
    in: 0.08,
    out: 0.78,
  },
  cityMs: 120,
  flash: { alpha: 0, ms: 320, reach: 3.4 },
  ring: { alpha: 1, ms: 500, from: 4, grow: 34, casing: 3.2, line: 1.5 },
  calm: 0.5,
  reducedMs: 200,
} as const;
/**
 * How long the result screen waits after `match_end` when a capital was captured (#819): the render
 * delay of the snapshots (0.2 s), the end of the fight in a hurry (`CAPITAL_BEAT` in `lineStory.ts`, #1077)
 * and the flood (`CAPTURE.ms`): the city has changed its colour before the result covers it.
 */
export const CAPITAL_RESULT_DELAY_MS = 1700;
/**
 * How strong the hit of a road fortification is (`tollLayout.ts`): "Stronger" (owner, 2026-10-21) is 1.6,
 * "medium" 1.0.
 */
export const FIGHT_FX_STRENGTH = 1.6;

// --- Planned orders: the geometry of the ribbon (#431, #519; Engraved #851) --------------------------
// A planned order is a ribbon from the start city to the target, the same shape for both sides: the
// body and the head ONE closed outline, an arc that always bulges toward the top of the screen (it
// never runs over the caption of its start or its target). Its material is `RIBBON_ENGRAVED`.
export const RIBBON = {
  /**
   * Body width; the tail narrows to `tailRatio` of it. Head 31 x 22 at this body (the mockup's
   * `arrowShape(..., 6.6, 22, 15.5)` with its taper 0.82).
   */
  body: 13.2,
  tailRatio: 0.82,
  headWidth: 31,
  headLength: 22,
  /** The burin front across the fill stops `inset` short of the edges. */
  front: { inset: 1.2 },
  /** The ribbon bends at most this share of its chord toward the server's path (one smooth curve). */
  maxBend: 0.3,
  /**
   * An order with no path to follow (a neighbour, or the opponent's) is an arc bending this share of
   * its chord toward the top of the screen (the sign of `arcBend`: negative is up for an arrow
   * going right; `orderBend` flips it for one going left). A path that bends less than `minBend` of
   * the chord, or bends down, gets the arc too.
   */
  arcBend: -0.45,
  minBend: 0.12,
  /** The tail starts this far outside the circle of the start city, and at least `slotClear` from the barracks mark (the B1 column) and `badgeClear` from the VP badge. */
  startGap: 13,
  startMax: 60,
  slotClear: 26,
  badgeClear: 20,
  /** The narrow end of the body is never thinner than this on screen (CSS px). */
  minTailPx: 8,
  /** The bonus pill sits `bonusBack` before the end of the arc, on its outer side. */
  bonusBack: 62,
  bonusMin: 20,
  bonusMargin: 3,
} as const;

/** A rejected order: the ghost shakes for `SHAKE_MS`, then fades out until `REJECT_MS` (U6). */
export const GHOST_SHAKE_MS = 200;
export const GHOST_REJECT_MS = 500;
export const GHOST_SHAKE_AMPLITUDE = 3;

/**
 * The cue of `X` on the map (#764): what was undone, at its place, for `ms` (Rewind fixed, #851:
 * `REWIND` below holds its look); at most `max` cues at once.
 */
export const UNDO_CUE = { ms: 1200, max: 4 } as const;

/**
 * The area of the city or province under the pointer (#762): a faint paper wash over the cell
 * and a thin rim inside its edge (the rim is the cue, not the tint).
 */
export const HOVER_AREA = { alpha: 0.14, rimWidth: 2.5, rimAlpha: 0.7 } as const;

/**
 * The cut-off arrow (#762): a move refused because the CP did not pay for it. It stays clearly
 * longer than another refusal (as long as the CP badge is marked, `CP_SHORT_FLASH_MS`), fades only
 * over its last `fadeMs`, is bolder, in the alarm red, and is crossed out where it is cut: the
 * cross is the shape that tells it, not the colour.
 */
export const GHOST_CP = {
  rejectMs: 1600,
  fadeMs: 500,
  width: 6,
  alpha: 1,
  color: ENEMY,
  /** Half the span of each bar of the cross, world units. */
  cross: 8,
  crossWidth: 3.5,
} as const;

// --- Orders on the map in the Engraved style (#851, part 3 of #829) ------------------------------
// Sources: docs/design/mockups/in-game-style-r5.html, Combined view (`burinArrow` B2,
// `undoRingW` W1, `planRibbon` E1, `ribbonAt` engraved, `highlight4` H3 'att')
// and ui-style 53 to 55. World units; every hairline at least one device pixel.

/**
 * The order arrow, Cased running (54h): a paper casing outside the dark one, the owner's colour
 * between two ink hairlines `half` either side of the axis, a solid barbed head, and a burin point
 * (a small ink lozenge) running to the head, one per `burin.step`. A ghost (an order the snapshot
 * does not show yet, and the path on hover) is hollow: the owner's hatch across the body instead of
 * the core, the head dark and hatched, the paper casing fainter.
 */
export const CASED = {
  half: 1.9,
  /** The dark casing is the body plus this. */
  casing: 4.6,
  paper: { extra: 2.4, alpha: 0.34, ghost: 0.22 },
  /** The core is the body less this. */
  coreInset: 0.6,
  ink: 0.9,
  head: { length: 12, width: 0.56, paper: 5.4, casing: 3, ink: 1, overlap: 2 },
  burin: { step: 46, speed: 30, half: 4.2, side: 2.3, casing: 2.2, fade: 14, margin: 4 },
  /** The hatch across a hollow body: `pitch` world units, at least `minPx` css px (zoom buckets). */
  hatch: { pitch: 2.6, width: 0.9, alpha: 0.9 * SOFT.hatch, minPx: 3 },
  /** The part of an order already walked: ink dots. */
  walked: { step: 5, radius: 0.75, alpha: 0.6 },
  /** The arrow leaves the ring of its start city by `startGap`, and stops `endGap` outside the ring of the target. */
  startGap: 2,
  endGap: 6,
  /** The target ring of an own order: a Fine ring in the own colour at `R + FINE_RING.r1`. */
  target: { width: 1.2, alpha: 0.9 },
} as const;

/** A refusal for CP (54h): a dark lozenge with an ink X on the arrow, `at` of its length. */
export const REFUSED = {
  at: 0.62,
  half: 6.5,
  ink: 0.9,
  cross: 3.4,
  crossWidth: 1.6,
  alpha: 0.8,
} as const;

/** The path on hover (54i): the hollow Cased arrow along the server's route, drawn out in `growMs`. */
export const PATH_SHADOW = { growMs: 350 } as const;

/**
 * Undo, Rewind (54b): a three-quarter ring winds round the group or the city from `ring.from` over
 * `ring.ms`, its head leading the turn.
 */
export const REWIND = {
  ms: 1200,
  ring: { from: 300, ms: 400, fadeFrom: 800, fadeMs: 400, gap: 5, casing: 3.6, ink: 1.2 },
  ringHead: { length: 7, width: 0.62, ahead: 5.5, casing: 2.4 },
} as const;

/**
 * A bounce, Line (#1160, ui-style 98.3; mockup `bounce-sweep.html`): an arrow round the helmet that was
 * thrown back, from below it over the side of the city to home, with the three ticks of a blow where it
 * struck. The line is that of the attack arc, the head that of an undo. Lengths in px at a scale of 1, which
 * follows the zoom within `scale`; angles in half turns.
 */
export const BOUNCE = {
  scale: { least: 0.8, most: 1.5 },
  /** The ring stands this far off the brim of the helmet; where it begins, and how far past the middle it ends. */
  gap: 3,
  from: 0.52,
  tip: 0.4,
  casing: 2.6,
  blow: { spread: 0.3, gap: 3.6, length: 3.8, casing: 3.4, casingAlpha: 0.8, ink: 1.4 },
  /** The way round and the blow as it passes the side of the city, ticks. */
  grow: { ticks: 6, blowFrom: 3, blowTicks: 1.5 },
  /** How slowly it fades at first: the power of the share of the way home done (1: evenly). */
  fade: 1.5,
  /**
   * It keeps this far off stores, figures and laurels, px; it may reach this far into the edge of a place, and
   * this far into that of the one it was thrown off, where it struck.
   */
  air: { full: 1.5, edge: 6, struck: 18 },
} as const;

/**
 * The scheduled order's ribbon in the Engraved material (`ribbonAt`, 53e, 54e): a dark plate under
 * the owner's hatch (own horizontal, `own`; the enemy's at 45 degrees, `enemy`), the prepared share
 * solid behind a burin front, an ink outline; the enemy's has a second contour inside (`inner`, a
 * share of the body). The fill of a gathering plan eases each new bonus in over `stepMs`, from
 * `stepDelayMs` after the server reported it, while the charge flies in from the warehouse (`flightMs`).
 */
export const RIBBON_ENGRAVED = {
  casing: 4,
  plateAlpha: 0.9,
  own: { angle: 0, pitch: 2.6, width: 0.9, alpha: 0.85 * SOFT.hatch },
  /**
   * The enemy's at the angle of its Border band (`BORDER_BAND.enemyAngle`), so the two read alike. The
   * warning is bright (#1077): nearly the whole body in its colour under thin dark rules.
   */
  enemy: { angle: -45, pitch: 3, width: 2.35, alpha: 0.95 },
  outline: 1,
  inner: { share: 0.64, alpha: 0.7, width: 0.8 },
  front: { casing: 3, ink: 1.2, lozenge: 4.4 },
  tail: { own: 3.4, enemy: 5.2, inner: 2.4, ink: 1.4, innerInk: 1.1 },
  /** The ghost of a sent plan (`ribbonGhost`): the outline alone on a faint own tint. */
  ghost: { fill: 0.12, casing: 3.6, ink: 1.2 },
  stepMs: 900,
  stepDelayMs: 250,
  flightMs: 500,
  flightLift: 10,
  charge: { outer: 7.2, inner: 4.8 },
  /** The pill: a thin Engraved panel with a chevron slot per asked bonus (at most `slots`), or "+N". */
  pill: {
    height: 17,
    slot: 11,
    pad: 5,
    chevron: 10,
    slots: 5,
    fontSize: 12.5,
    rimAlpha: 0.4,
    plateAlpha: 0.93,
    gap: 4,
  },
  /**
   * The target of an enemy order (Fine rings 'att'): an arc at `R + FINE_RING.r2`, `span` radians
   * each side of the way the ribbon comes in, a tick at each end, in the enemy's colour (over an own
   * city nothing, #1100). `march`: the chevrons of the attack sign of a fight (`LineView`). The enemy's head stops `foeGap` outside it.
   */
  attack: { span: 0.62, width: 1.8, tick: 2.6, tickWidth: 1.2, tickCasing: 2.4, foeGap: 3 },
  march: {
    count: 3,
    rate: 0.9,
    from: 12,
    run: 9,
    tip: 2.8,
    back: 2.2,
    notch: 0.4,
    side: 3.8,
    casing: 2.4,
  },
} as const;
