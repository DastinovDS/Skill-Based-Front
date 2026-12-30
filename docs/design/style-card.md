# Style card: the hand of the game

Lay every new thing beside this card and its picture before anyone sees it. The game is an **engraving**: thin ivory ink on dark, one colour a
side, hatching instead of shading. Taken from the client and measured in its frames; where [`ui-style.md`](ui-style.md) says otherwise, the client counts.
`§` is a section of that guide; constants without a file are in `apps/client/src/render/style.ts`. Widths are CSS px at zoom 1. All of the map in view
is zoom 0.55 to 0.8, close is 1.7.

![Crops of the client at 1:1, close and with all of the map in view](mockups/img/style-card/style-card.jpg)

## The map

- **Line.** Ink `#ccc0a6` of 1 to 2.4, a line of colour up to 3.4, always on a near-black casing (`CASING`) 1 to 2.5 wider on each side; never
  thinner than 1.3 device px (`SOFT`, `softness.ts`, §65). Ends and joins are round. Contrast makes a line important, not breadth.
- **Own order** (`CASED`, §53, §54): a colour line of 3.2 between two ink hairlines of 0.9, casing 8.4 in all, small ivory lozenges on the way.
  Not confirmed: the same line hollow, with cross rules.
- **Heads** are barbed: 12 long, 13 wide, a notch at the back, ink rim, casing. Never a plain triangle.
- **The one broad body** is a planned order (`RIBBON`, `RIBBON_ENGRAVED`, §53, §54): 13 wide, nearly parallel sides, head 31 x 22,
  from place to place, hatched until its bonus is gathered and solid after that. Nothing else on the map is a broad arrow, band or wedge.
- **Fill or hatch.** Solid colour = it is there: a charge, a charged helmet, a gathered bonus. Hatch = spent, or still to come.
- **Sides** differ without colour. Own: level rules, plain lines. Enemy: rules at 45 degrees, and a second line inside or a row of beads
  (`BORDER_ENGRAVING`, `engraving.ts`; `PLACE_EDGE`, §93). Nobody: grey.
- **Rings** are fine: ink 1 on casing 2.6, 5 to 11 outside the edge of a place (`FINE_RING`, §55). A selected group has corner ticks (`CORNER_TICKS`, §72).
  Undo is an ink arc of 1.2 with a small head (`REWIND`, §54).
- **Helmet** (`HELMET_ENGRAVED`, `UNIT_SIDES`, §54 to §57, §86): ink edge 1.25 (all spent: 1.7 in the colour), casing 6, 24 to 42 high, colour up to
  the level of its charges. Its shape, size and line widths do not change. Unknown = an outline of beads with `?`. A unit being made = a dark helmet in
  a dashed outline, its new parts lit warm white for the moment (`RECRUIT.light`, §87). Fallen = small and dim under an ink cross (`FALLEN_LOOK`,
  `helmetInk.ts`, §91).
- **Number in the helmet** (Two inks, `UNIT_NUMBER`, #1156, §97): EB Garamond 700, at least 16.5 px on screen; cut dark into a fully charged helmet (800, no
  halo), ivory with a dark halo otherwise. A range (`3-5`) stands on a plate at a place, in the helmet on a road: there a number never changes its place.
- **Enemy on a road** (`FIGURE`, `figureShapes.ts`, §99): the same barbed head as an order's, 2.2 px off the brim, 9.5 to 22 px long, aimed at the city and gone
  before its tip touches the ring. A plate with the charges and a lozenge only when the group is charged in part. Out of the fog: a cut across the road, a small
  hollow barb, one fine ring.
- **Plates** (`FIGURE`, `STORE`, §93): figures in EB Garamond 700 on a near-black plate, corner 3, no rim. A store is a row of lozenges: solid = a charge,
  empty = room for one.
- **Names and small counters** (`CAPTION`, `haloText`, §99): EB Garamond in ink on a dark halo of 3, never on a plate: cities 700 at 17 px, provinces 600 at 16 px,
  counters 700 at 11.6.
- **A time or a bonus** (`sealShapes.ts`, `BONUS_MARK`, §99): a near-black disc or square plate with one ink rule of 1 in a casing; the hourglass is engraved.
- **Roads.** Own (Inlay, `ROAD_OWN`, #1160, §98): 3.4 of the player's colour on a dark bed of 6.4 at 0.75, no light in it; the colour at 0.62, the darker
  ones more (`roadTone`: Minium 0.7, Violet 0.83, Madder 0.88). Between sides: grey dashes (`ROAD_BUFFER`). In fog: dots (`ROAD_FOG`).
- **Fight** (`lineInk.ts`, `RIBBON_ENGRAVED.attack`, §84 to §86): thin shot lines of 1.9, short strike ticks, a thin arc at the side attacked.
- **Bounce** (`BOUNCE`, §98.3): the line of that arc, 1.8, round the helmet that was thrown back, the barbed head of an undo towards home, three
  short ink ticks where it struck. It gets weaker all the way home; it is quieter than an own order.
- **Terrain mode** (`PATTERN_GROUND`, #1209): muted stone under ink dots, firs and hatching, the sea under long fine rules; its table has words under one rule.
- **Fog** (`RULED_VEIL`, `engraving.ts`): the ground goes grey under level dark rules; what is remembered is dim and in beads.

**Colours** (`apps/client/src/theme/tokens.ts`): a player's colour (Lapis `#86a6ea`, Minium `#e5785e`, four more) only for what belongs to that player; ink for
edges and figures; amber `#e6ab42` only for a warning; pale gilt `#e8d594` only for victory points; green and red only in the chevrons of a bonus.

**Never:** glow, blur, gradient or drop shadow on a mark; plinths; flat thick shapes and sticker outlines (the planned order is the one exception);
bodies that taper to a point; square-cut strokes; cold white rims (`PAPER`); pills; system font; a state told by colour alone.

## The interface

- **Ground** is dark warm stone (`stone` in `tokens.ts`); in a match near-black at 94 to 97 % with one ivory rule of 1 px. Corners are square.
- **Frame** (`.rule-frame`, `theme/primitives.css`, §58, §59): two rules of 1 px, 4 px apart, stepped corners with a lozenge.
- **Buttons:** one ivory tablet for the main action (`.lapis-btn`); the rest are two rules with no fill; a dangerous one has its rules in minium.
- **Type** (`FONT`, §58): Cinzel for titles, labels, buttons and keys, spaced; EB Garamond for running text and every number. Nothing under 12 px (§7).
- **A quantity to set** (`Slider.svelte`, `SplitMenu.svelte`, #1209): a ruled scale of ten parts with a lozenge; a split is a line between the units themselves.
- **Signs** are line icons of one weight, 20 px in a match, with meaning in the shape. Bars: own filled, enemy hatched.

## The order of loudness

(accepted by the owner, 2026-12-30)

1. The alarm of the own capital (thin amber rays, §92) and amber warnings.
2. Fights, enemy plans, helmets and their numbers.
3. Own orders and the selection.
4. Places, stores, victory points, buildings.
5. Borders, roads, names.
6. Terrain, provinces, fog.

A new sign says which step it is on and is no louder than what stands there. Loud means contrast and place, never size.

## Motion

- A state stands still; an event moves once, then rests on a still sign. Attention pulses 2 to 4 times and stops.
- Quick 160 ms, a change 320 ms, an event 1000 ms; no overshoot, no glow; lines are drawn as by a burin.
- The rules, the curves and less motion: [`motion.md`](motion.md).

## An older hand: do not copy

Still in the client, drawn before this style; not a neighbour to match: round corners of the replay viewer and its timeline, of the status bar, of the
failure panel and of `.card`.

---

**Stale when** the client's look no longer matches a line or a crop here. Whoever changes the look renews the card and its picture
(`mockups/src/style-card/sheet.mjs`) in the same PR.
