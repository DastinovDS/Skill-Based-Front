# The live match: a manual checklist (QA-01, #68)

Two people, two computers, the internet, one evening (about 1.5 hours). Each line is something to do and what must be
seen. Ruleset `mvp-7` (the default of `mise run stack`), no phones. The rules are in `docs/design/mechanics.md`.

**Browsers.** A plays in Safari, B in Chrome; swap for match 2. The automatic browser tests run in Chromium only, so
in Safari nothing is covered by them.

**The column "Auto"** says what a test already proves, so nobody has to prove it again by hand:
`R` the rule (tests of the simulation), `S` the server (server tests), `E` the whole flow in Chromium (`e2e/`),
`C` the client logic (Vitest, no real browser), `-` nothing. With `R` a person only checks that the screen shows it.
With `E` or `C` and no `R`, skip it in Chrome and look at it once in Safari.

Write each failure down with the browser and the match clock, and press `F8` (on a Mac laptop `Fn`+`F8`).

## Before the evening

- [ ] The host: `mise run stack` (not while someone plays: a restart ends the running match), and `caffeinate -dims`
  in a second tab so the Mac does not sleep.
- [ ] Both open the permanent address of the owner's stack, not `localhost`: the invite link is built from the address
  in the browser (`apps/client/src/app/InvitePlinth.svelte`, `window.location.origin`), so a `localhost` link would not
  reach the other person. Only if the permanent address is down: `mise run share` (`docs/ops/deploy.md`, section 9),
  and send its printed link; it changes on every run.
- [ ] Both enter a nick. Each browser is its own guest.

## Match 1: a private match on Narrows, show everything (take your time)

### Getting in

| Do | Must see | Auto | OK |
|---|---|---|---|
| A: Invite a friend, pick Narrows, Get the link, Copy link | "Copied", "Waiting for a friend...", the minutes left | E, S | |
| B opens the link | A sees "B joined"; both press Ready, the match starts for both | E | |
| Look at the start | "Your capital is here" over your own capital; the clock counts down from 15:00; you start with 3 CP, Balance | R | |
| A third browser opens the same link | it is refused | S | |

### Moving and seeing

| Do | Must see | Auto | OK |
|---|---|---|---|
| Click a helmet, then a neighbouring neutral place | the route, the group walks, 1 CP is paid, the place turns your colour | E, R | |
| Send a group with no charged unit to a neutral place | not taken: "no charge to pay", the group turns back (a capture costs 1 charge) | R | |
| Press `X` right after an order | the group turns back; with nothing selected `X` undoes your last action | C | |
| Look around | you see only places next to your own groups; enemy numbers may be exact, a range or only "an enemy is there" (`T` shows the terrain map) | R | |
| Press the right mouse button and drag (trackpad: two fingers), use the wheel, press `H` | the map moves, zooms at the pointer, then fits the window | C | |
| Click a group of several units, `S`, split; `G` on two groups in one place | two groups, then one | R, C | |
| Send more units than a place on the way holds | the split offer ("at most N fit the way") | R, C | |

### Economy and building

| Do | Must see | Auto | OK |
|---|---|---|---|
| Watch for a minute | the capital's next charge shows in the bar; charges travel along your roads by themselves toward the places next to the enemy; no lines to draw | R | |
| `Q`: choose Economy, then War, then Balance | the chip changes; Economy: charges come faster and CP slower; War: the opposite | R | |
| Let CP reach 5 | no more is added ("CP are at the cap") | R | |
| A city, Barracks | it is paid in charges (3) from the warehouse and the units standing there; a hammer over a wall that fills; ready 10 s after the last charge | R | |
| `R` in a city with barracks, three times | 1 CP each, a stack of helmets above the city, one unit every 3 s; the fourth is refused | R | |
| `X` on the city with a queue | the last recruit goes: full CP back, half for the one already in work | R | |
| A city, Factory (try a fourth factory) | 4 charges, 10 s; "Factories: N of 3"; no more than 3, the capital counted | R | |
| Fill a place above its room | the figure at its foot turns amber (such as 12/10), one unit is lost every 3 s | R, C | |
| Recruit in a city that has no room left | "City full" | R, C | |

### Orders together, forts and fights

| Do | Must see | Auto | OK |
|---|---|---|---|
| Select a group, point at an enemy place, hold `E`, turn the wheel to +3, click | B sees an arrow and an alert at once; A's group waits and gathers 1 bonus every 3 s from the warehouse of its place; it leaves when the number is reached; there is no release button | R, C | |
| `X` on a gathering group | the plan and its arrow go; the charges it took stay spent | R | |
| `Shift`-click two groups (or `Shift`-drag a box), click an enemy place | they arrive together; the nearer one waits under an hourglass | R, C | |
| The same onto your own place | they gather there for half the price | R | |
| A city or province, Fortify road, click a road | 1.5 CP, works after 10 s; an enemy crossing it loses 1 charge per started 3 units; it is gone when the place is captured | R, C | |
| Fight in a place with a few units each | two lines of helmets, a round every 2 s; equal charges cancel out, a spare shot kills a unit; after it, marks where units fell | R | |
| Attack a city on the plains, then one in the mountains | plains: the defender loses one charge at contact; mountains: one bonus shot for the defender | R | |
| Try to send away a group that is in a fight | refused ("In a fight"); you can only send more groups in | R, C | |
| Scroll until your threatened city is out of view | a sign at the edge of the screen; a click goes there; `Space` goes to an alert | C | |
| The enemy plans against your capital | the warning on your own capital | C | |

### Pause, connection, end

| Do | Must see | Auto | OK |
|---|---|---|---|
| Each presses Pause once | a banner for both, the clock stops, "resumes in N s" (at most 60); a second pause is refused | E, S | |
| B turns Wi-Fi off for 10 s | "Reconnecting", the match goes on, B comes back without losing the match | E, S | |
| B reloads the page | B is back in the same match (menu: Return) | E | |
| B opens the match in a second tab | the first says "Opened elsewhere" and stays quiet | S | |
| Cut a part of your places off from the capital | a part without a factory loses charges after 10 s, warehouse first; units do not die | R | |
| Take the enemy capital | the match ends at once for both: "You took the enemy capital." / "Your capital fell." | R | |

## Match 2: a real match on a New map, played to win (browsers swapped)

| Do | Must see | Auto | OK |
|---|---|---|---|
| A invites with "New map" | "Drawing the map...", then a match on a map neither has seen; it is readable | S | |
| Play to the clock | every 30 s each side gets victory points for its cities (capital three times); "One minute left!"; at 0:00 the result screen agrees for both | R, E | |
| Note the frame rate and delay | no stutter, orders answer within a moment on both computers | - | |
| Result screen | reason, score, units killed and lost, cities and provinces captured | C | |

## Match 3: one person, about 15 minutes

| Do | Must see | Auto | OK |
|---|---|---|---|
| Play a bot (Easy, Narrows); Forfeit and leave | it plays; you see "Defeat" | E | |
| `?` in a match, Settings: interface scale 125 % and 150 % | the whole HUD grows, nothing covers anything, orders still work | C | |
| Settings, Change the keys: move Recruit to another key, use it, Reset all | the new key works at once, in the match and after a reload (Safari: choosing the action must react) | C, E | |
| `M` and the sound button; Motion: Reduced | sound off and on; less movement, nothing lost | C | |
| Double `Esc` | the dialog "Leave the match?" | C | |
| Watch the replay | Play and Pause, ×1 ×4 ×16, the position slider, View as each player and Both, Fog, Back | E, C | |
| A third person opens `?replay=<id>` of your match | "Only the players of this match can watch its replay." | S | |
| Main menu, `?`, Tutorial | chapter select; the chapters play to their end (see `docs/qa/newcomers.md`) | E | |
| The menu in a second account: Open matches | a lobby match can be offered and joined | S | |
| Set a password, log out, log in on the other computer | the same nick and history | E, S | |

## Runs

Note the date, the browsers and OS, the delay between the two, and the result. Bugs go to issues; #68 closes when every
line above has passed.

| Date | Computer A | Computer B | Network | Result |
|---|---|---|---|---|
| 2026-10-07 | local, two browser contexts (old rules) | | none | closed by #190; two computers not run |
