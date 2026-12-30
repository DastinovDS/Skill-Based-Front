# Motion rules

Read this before you design or code a movement. **[accepted]** (owner, 2026-12-28, #1086). The process (mockup, choice, code) is in [`ui-style.md`](ui-style.md), section 23; the look of each effect is in its own section there. Accepted looks are not reopened: where a rule meets one, name the conflict; the look stays until the owner says otherwise.

Evidence of a rule: **[measured]** in an experiment or by the team, **[standard]**, **[practice]** of platforms and studios, **[owner]** decided, **[opinion]** not tested.

## 1. Answer these first

Five answers go into the issue or the PR before anything is drawn.

1. **Which message is it?** State, progress, cause, result, or a call for attention. A **state gets no motion**, only a static sign.
2. **What did the server send, and in which snapshot?** Motion starts there, never ahead of it (AGENTS.md 7.1, 7.3).
3. **How often in a match, and how many at once at the fit zoom?**
4. **Which static sign is left when it stops?** Who looked away must still learn it.
5. **What cuts it short?** A new order, a new owner, a jump in a replay.

## 2. Start values

Curves come from `apps/client/src/theme/tokens.ts`: `settle` appears, `travel` goes from A to B, `engrave` moves HUD gauges; linear for real time, a sine for a pulse. New code imports the easing from there: no new easing function, no raw `cubic-bezier()`; old copies go when the file is touched. A number is written once, in `tokens.ts` or in the constants of its effect. The classes below have the duration tokens `DURATION.quick` (160), `change` (320) and `event` (1000), in CSS `--t-quick`, `--t-change`, `--t-event` (#1087).

A response to an action starts within 100 ms.

| Class | For | Start with | Curve | In the client |
|---|---|---|---|---|
| Quick | menu, toast, hover, leaving | 160 ms (`quick`) | `settle` | `radial-open` (`Radial.svelte`), `toast-in` (`ToastStack.svelte`) |
| Change | a value, a level, a token that comes or grows | 220 to 320 ms (`change`) | `settle` | `TWEEN_MS`, `PRESENCE_MS`, `BUMP_MS` |
| Travel | from A to B before the player's eyes | 450 to 600 ms | `travel`; HUD gauges `engrave` | `BUILD_PAY.flightMs`, `DURATION.captureWalk` |
| Event | rare and large, once | up to 1000 ms (`event`) | `settle` or ease-out quad | `CAPTURE.ms` |
| Fight | everything inside a round | a share of `combat.round_ticks` | by role | `PARRY` |
| Real time | a road, a countdown, a build | as long as it really takes | linear | `net/interpolate.ts` |

| Lever | Start with | Do not pass | Why |
|---|---|---|---|
| Growth of a sign | its edge moves 2 CSS px (16 % at 24 px) | 3 px a side | below 1 px it is not seen, above 3 px it reads as another sign [opinion] |
| Shake | 1.5 to 3 px, 200 to 400 ms, dying out, the sign only | never the map or the camera | one place must not shake the other forty [opinion] |
| Arc | a lift of 10 to 14 units | the shots of `ETCH.lift` | a straight line slides, a low arc is thrown [practice] |
| Stagger | 60 ms for a row, 150 ms to be counted | the whole row 600 ms | rhythm, not clarity: tracking does not improve [measured] |
| Hold | a numeral 0.6 to 1 s, a finish sign 3 s | the next event of the same place | it is read while it stands still [opinion] |
| Exit | shorter than the entry, from 160 ms | 300 ms | attention has moved on [practice] |
| Overshoot | none | a stamp: 3 % under, one return | the material is ink and metal [opinion] |

The other exception to "no overshoot" is the waiting sketch before a match. Not for new work in this style: glow, blur, squash and stretch, elastic curves, sparks, a wind-up before an event that has already happened (it lies about the time).

## 3. Several movements, one event

1. **One main movement.** A second one starts at least 100 ms later, or is clearly weaker in size or contrast. [practice]
2. **An effect starts in the frame its cause lands.** A gap breaks the link between them. [measured; the limit in ms is not confirmed]
3. **At most three steps: cause, hit, result.** Simple staging helps, complex staging adds errors. [measured]
4. **The newest snapshot wins.** A running movement goes on from the value on screen (`EaseTween`), it neither restarts nor queues. An ending that is only played is cut within 0.4 s. [owner for the fight, ui-style 85]
5. **The opponent's version is calmer** than the player's own (`CAPTURE.calm`). [owner]

## 4. What repeats, what runs in many places

1. **A call for attention pulses 2 to 4 times** (a smooth sine, period 0.8 s or longer), then rests on its static sign. It pulses again when the danger grows. **Exception [owner, 2026-12-28]: the alarm of the own capital pulses as long as the danger lasts.** Motion at the edge of sight is noticed almost always, more beats only distract. [noticing measured, count opinion]
2. **One call for attention moves at a time**, the most urgent one; the others stand still. [opinion] In the client: `hud/edgeCalls.ts` for the signs at the screen edge, which also rest while the capital calls (#1087).
3. **A progress sign may move as long as its job runs**, in its own place, at the true pace.
4. **Time budget:** duration times number per match. Over 30 s in total: shorten it, or remove the motion. [opinion]
5. **Never more than three flashes in any second**, all places together. [standard, WCAG 2.3.1]

## 5. Less motion

One switch: `reducedMotion()` (`render/motion.ts`) in TypeScript, `:root[data-motion='reduced']` in CSS. Never a media query: the player's setting overrides the system. **[owner]**

- Gone: travel, growth, swelling, shake, pulses, flashes, waves, the rise of numbers, running dashes and chevrons, shots.
- The final state comes at once, or by a cross-fade up to 200 ms; **a hold stays as long as before**.
- Kept: numbers, toasts, results, states. Every state still differs in one still frame (an alert ring stands still and keeps its `!`).

## 6. Cost

1. **First choice: position, scale, rotation, alpha, tint of a baked sprite.** Against flat drawing: 0.84; a blur on every object: 1.55. [measured, ui-style 24.4]
2. **`Graphics.clear()` in a frame only while the effect lives**, for a small shape; an idle frame does not touch it (as `captureRings` in `effectsView.ts`). Fixed looks are baked, or swap a `GraphicsContext`.
3. **Masks:** a hard shape. A soft-alpha mask runs through the filter pipeline: one object at most.
4. **A shader** only for one large area at a time (`floodView.ts`). **No filter on anything that moves.**
5. **Pools.** Nothing is created per frame.
6. **CSS:** `transform` and `opacity`; on one small element also `stroke-dashoffset`, `clip-path`, `mask-position`, colour. No new `width`, `left` or `flex-basis`.
7. **A movement is a pure function of its age** (ticks or ms) in a `*Layout.ts` file, so it can be tested and frozen.

## 7. Check the result

1. **A strip of stills:** 0, 10, 25, 50, 75, 100 % of the movement and one at rest. At real size, at the normal and the fit zoom, at pixel density 1 and 2, and once with less motion. Map: `?at=<tick>`, `?flood=<ms>,...`. HUD: `getAnimations()` held at a `currentTime` (as `hold` in `visual/shots.spec.ts`).
2. **It passes when:** the sign is whole and not taken for another in any still; the main movement can be named from the strip alone; no numeral is covered while it should be read; the last still equals the static sign; a hatch keeps a pitch of about 4 px at density 1 (as in ui-style 86).
3. **Then live:** `/?scene=demo&motion`, or the mockup at full and at one fifth speed. Stills hide a stutter and a wrong rhythm. The PR says whether it was seen moving.
4. **Many at once:** `mise run perf` before and after, when more than one object moves per frame.

## 8. How to write a movement down

One line per movement, in a brief and in a table of variants:

> message; trigger; what moves, from and to (px); ms and curve; second movement and its delay; hold and exit; times, and how many at once; cut by; less motion; cost

> result; first snapshot with the new owner; ring, radius 20 to 36 px; 500 ms `settle`; none; no hold, fades with the growth; once, up to 3 at once; a new owner; no ring, the flag stays; one small Graphics while it lives

## Sources

- [measured] [Heer, Robertson, 2007](https://homes.cs.washington.edu/~jheer/files/2007-AnimatedTrans-InfoVis.pdf) (staging), [Dragicevic et al., 2011](https://cs.au.dk/~elm/pdf/timedistort.pdf) (easing and tracking), [Chevalier et al., 2014](https://doi.org/10.1109/TVCG.2014.2346424) (stagger), [Scholl, Tremoulet, 2000](https://perception.yale.edu/papers/00-Scholl-Tremoulet-TICS.pdf) (cause and effect), [Bartram, Ware, Calvert, 2003](https://www.interruptions.net/literature/Bartram-IJHCS03.pdf) (motion at the edge of sight)
- [standard] WCAG [2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html) (flashes), [2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) (stopping motion over 5 s)
- [practice] [NN/g on duration](https://www.nngroup.com/articles/animation-duration/), [Chang, Ungar, 1993](https://bibliography.selflanguage.org/_static/animation.pdf) (arcs), [PixiJS 8 performance](https://pixijs.com/8.x/guides/concepts/performance-tips) and [Graphics](https://pixijs.com/8.x/guides/components/scene-objects/graphics), [web.dev on animations](https://web.dev/articles/animations-guide)
