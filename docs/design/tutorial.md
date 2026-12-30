# How to play: the tutorial round (#806)

**Status.** The structure (five main chapters, the first match, an optional Advanced side road) and the look are the
owner's decisions of 2026-11-13 **[accepted]**; the owner's review of the walkthrough (2026-11-13, round 3) is binding
and is built in: no concept before its explanation, the HUD gated per beat, actions locked per beat, the simulation
paused while a card explains, failures only where the failure is the lesson (section 1); so is the owner's second review
(round 4, 2026-11-13: no number the interface shows or a newcomer does not need, no caption that repeats the card or the
mark, short natural sentences, two buttons on the Seal); so is the owner's third review (round 5, 2026-11-13: the
chapter select Charter, the Advanced chapter "Supply distribution", a popup instead of the forced start, no chapter row
on the intro, and a note per screen). The defaults of section 9 are in force until the owner changes them. PR 1 of
section 7.10 (server, bots, data) is in the code; section 7 records what it built, and where it had to differ from the plan
(each such place says so). PR 2 (the client's chapters) is in the code too; section 7.11 records where it had to differ.
PR 3 (the first match's hints and the rules reference, How to play v1 removed) is in the code; section 7.12 records
where it had to differ. The player feedback of 2026-11-14 (review 5) is built in: its chapter content (texts, beat
order, maps, scripts, chapter IV's clock) in #1054 (section 7.15), its presentation in #1053. The player feedback of
2026-11-15 (review 6: complete sentences, builds in two steps, no lit supply after chapter II) is built in by #1059
(section 7.16). The attention review of 2026-11-16 (approved by the owner 2026-11-18: the Complete screen keeps
the result only, repeated cards and sentences go) is built in by #1075 (section 7.18). The rewrite of chapters I to V
(accepted by the owner 2026-12-29: about half the text, a click anywhere goes on, no card over the interface) is built in
by #1092 (section 7.19). The chapter screens of round 7 (accepted 2026-12-29: no intro, the next chapter from the result,
the first match after V) are built in by #1104 (section 7.20); section 1 and the as-built sections 7.11 to 7.18 tell the history with the beat ids of their time. The mockup is
[`mockups/tutorial.html`](mockups/tutorial.html) (the chosen look); the whole tutorial, screen by screen with the final
copy and the gating, is the walkthrough [`mockups/tutorial-walkthrough.html`](mockups/tutorial-walkthrough.html)
(section 8). The texts of section 4 and section 5 are the final copy; the walkthrough shows them on the real frames.

The tutorial teaches the main ruleset `rulesets/mvp-7.toml`. Every rule below is checked against
[`mechanics.md`](mechanics.md) (DEC numbers in the tables), every chapter script was played on the real simulation
(`gow_sim`, `mvp-7`, map tempo included) and its outcome is written next to it with its ticks (section 4, "Verified").
No rule is added or changed: the tutorial needs no DEC and no `SIM_VERSION`.

Contents: 1 the owner's decisions; 2 what is taught and where; 3 the screens and the flow; 4 the chapters (with the
gating, the locks and the pauses of every beat); 5 the hints of the first match; 6 the rules reference; 7 the technical
plan; 8 the look; 9 open questions.

---

## 1. The owner's decisions [accepted]

**Round 1 (2026-11-13), kept.** The opponent of a chapter is scripted (an exact command sequence, the lesson is always
the same), the first match is against `@easy`. ~~A new guest's first "Play" starts the tutorial, with a visible
"Skip";~~ **[superseded by round 5]**: a popup offers the tutorial on the first entry; it is reachable later from the
menu. Completed chapters are kept on the account (7.8); any chapter can be replayed. The old How to play text page becomes a
short rules reference whose numbers come from `ruleset_public`; `regen:howto` and the v1 text go away when the tutorial
lands. The combat rules card of #766 was closed into this issue (2026-11-09): its rows are covered by chapters IV and V
and the reference.

**Round 2 (2026-11-13), the structure.**

1. **Five main chapters**, then the first match against `@easy`, plus an optional **Advanced** side road:
   - **I. Units and movement:** a unit, the helmet and its number, moving, capacity, a capture costs a charge (the
     helmet's fill), cancelling an order, vision by terrain, speed by terrain.
   - **II. Map and economy:** CP (what they are, where they are shown, what they buy), the capital's charges, the roads
     carrying them to the front by themselves, warehouses and units filling up from them, a cut-off pocket and its
     starvation.
   - **III. Building:** factories and barracks, paying a building with the units' own charges (progressive payment,
     DEC-41 item 7), recruiting, and the stances (Economy, Balance, War) as the throttle of the economy.
   - **IV. Attack and fight:** a charge is a shot, rounds, planned orders and their bonus (visible to the enemy), no
     retreat, how to win (VP, the capital, the match clock).
   - **V. Defence:** terrain in a fight (DEC-45: plains bad for the defender, mountains good), road fortifications,
     answering a visible planned strike.
   - **Advanced (optional):** "Group orders" (DEC-48 `GroupMove`); since round 5 also "Supply distribution" (DEC-43,
     DEC-50: how the charges find the front). The chapter "Rally points" left with the rally point (#1099).
2. **Each chapter is 1 to 2 minutes with one clear goal** (several beats allowed). "Skip" is on every screen, and the
   player may go to the first match after any chapter.
3. **The first match** keeps its hints, shrunk to what the chapters do not cover (section 5).
4. **The look** (mockup round 1): hint card **Leader**, goal mark **Compass**, chapter intro **Sheet**, chapter result
   **Seal**, chapter select ~~**Road**~~ **Charter** (round 5), hint of the first match **Leader** (section 8).

**Round 3 (2026-11-13, the owner's review of the walkthrough).**

1. **A concept is never used before it is explained.** The chapter order stays (units first). Chapter I has no CP on
   screen and no word about prices (it starts at the CP cap, so CP never block); CP appear in chapter II with their
   explanation. Chapter I introduces a charge only as "the helmet's fill; a capture costs one"; where charges come from
   and how units refill is chapter II. Every screen was audited for this (the list is in the PR of round 3).
2. **The hint style:** one idea per card, plain words, what it is and how it looks on screen. Chapter I's texts are
   the owner's, polished (section 4.1); the other chapters are rewritten in the same style.
3. **Tutorial mechanisms** (section 4, common rules; section 7):
   - **UI gating:** every beat says which HUD pieces and map marks are visible (`ui`). No match timer in the
     tutorial, except the one beat of chapter IV that explains how to win. Stances hidden until chapter III.
   - **Action locks:** every beat lists the commands it allows (`allow`); everything else is disabled in the client and
     refused by the server.
   - **Freeze:** while a card explains, the simulation is paused (`pause`); it resumes on "Continue" or when the player
     gives the asked command.
   - **Failures:** a failure branch stays only where the failure is the lesson (chapter IV: an ordinary attack bounces
     where a planned one wins); every other mistake is prevented by a lock or a pause.
4. **The walkthrough** shows the gating: only the unlocked HUD, locked controls disabled, paused screens marked.

**Round 4 (2026-11-13, the owner's second review: "avoid extra text in the game").**

1. **No number the interface already shows or a newcomer does not need.** A card keeps a number only when its lesson
   cannot be understood without it and the screen does not show it; since this round no card quotes a ruleset number
   (prices are in the menus and the order ghost, capacity in the figure of a place, the factory limit in the counter, the bonus on
   the wheel and the pill, the countdowns on the marks). The rules reference keeps the numbers a player looks up
   (section 6).
2. **No duplicate or redundant captions.** No pointer line ("Look at the top left", "Watch the rounds"): the Compass
   mark already points. An action line stays only when it tells the player something the card and the screen do not
   (what to click or press); a card that already says what to do has none.
3. **Natural sentences:** short, plain English, one idea per card, no stacked facts. Chapter I keeps the meaning the
   owner approved in round 3, trimmed the same way. Every card of section 4 and every hint of section 5 was rewritten;
   the cards went from 1145 words to 769 (46 cards and hints, say and action lines).
4. **The chapter result (Seal) has two buttons:** "All chapters" (primary) and "Replay chapter" (secondary, a real
   button). No "Next chapter" and no "Play your first match" on it: the player goes on from the chapter select, and
   leaves to the main menu from there (section 3).

**Round 5 (2026-11-13, the owner's third review of the walkthrough and of the chapter select variants).**

1. **The chapter select is Charter** (`mockups/tutorial-roadmap.html`, round 1 of its own): a stone sheet of seals, the
   client's menu icons as emblems. The way to the first match, the weak point of Charter in round 1, is made explicit:
   the main rule ends in an arrow at the first match's seal, and the detail of any chapter carries a second button,
   "First match" (section 3).
2. **A new Advanced chapter, "Supply distribution"** (section 4.8): how the charges find the front, shown on the map
   rather than told: the front first, the nearest spare charges answer, one charge per road at a time, a lost road
   loses its charge, an empty army calls first, the front moves with a capture. Played on the simulation like every
   chapter.
3. **The first entry is a popup** that offers the tutorial, with "Don't show again" (section 3, "Entry"), instead of the
   forced intro of round 1.
4. **The intro (Sheet) has no row of chapters**: the phase strip "I, II, III, IV, V, First match" is gone from every
   intro (the chapter select shows it).
5. **A note per screen**, built in (section 4): I.2's action line names the target; I.3 in the owner's words; I.4 asks
   for nothing (its card is about the charge); I.5 asks for Elmstead and offers the cancel on the way, so no beat sends
   the army somewhere only to call it back; I.7 rings each terrain in turn; II.1 to III.6 in the owner's words, polished;
   IV.1 the shot rule in the owner's words; **IV.2 is three slides** that do the math of the attack; IV.3, IV.5, IV.7,
   IV.8 (where VP are shown) and IV.F in the owner's words. Chapter V, the Advanced chapters and the first-match hints got
   the same pass (shorter, "Click on" for every target, the owner's wording style). His wording is kept where it was
   correct; where it stated a rule wrongly it was corrected against `mechanics.md` (IV.2: against one defender the
   ordinary attack would win, so the slides do the math for the most the range allows).

**Review 5 (2026-11-14, player feedback relayed by the owner), the content.** The owner's decisions:

1. **Chapter IV shows, it does not tell** (P11): the three slides of IV.2 go. The player first attacks Ashwood
   head-on (the ordinary order is the asked action), the group bounces, one short card says why (its charges ran out
   before the capture), then the planned order. The shot rule of IV.1 stays, short.
2. **A clock in chapter IV:** from IV.10 (Ashwood taken) the match timer stays to the end of the chapter, one minute;
   when it runs out the chapter ends as won by VP (the director ends it like a reached goal; the Seal says so). The
   capital stays the main goal, and IV.11 allows the ordinary and the planned order on it.
3. **The stance stays open after chapter III** (P10) in IV, V and the Advanced chapters; recruiting and forts stay
   locked where they were.
4. **A pocket with a factory:** its garrison does not starve (DEC-43 item H3), but the factory stops (item H2); one line
   in the rules reference (the first match has no pocket hint).
5. The look of build and recruit progress and of the capital's next-charge indicator is a separate design decision,
   not part of the tutorial's content.

The rest of the feedback, per chapter (section 4): I teaches dropping the selection ({esc}) and its Seal lesson on
capacity is concrete; II's first CP come 3 s after its first card (a starting CP progress), the raid that cuts Coldwell
is lit as it sets off, the starvation card stands by Millbrook's group; III builds the barracks and recruits first,
the factory last, the stance at the end, its first build card in two steps (why, then the item in the open menu), the
payment card a little later; V shows the terrain chevrons from its start and explains them before the fight, and its
road fort weakens attackers (no "toll"); A1 says the real problem (the groups would not arrive together) and "gather"
instead of "rally"; A2 drops "Your capital has a barracks." and says the recruits walk for half a move; A3 says what
moving the front means. Every card, action line and Seal lesson had a "cut, do not add" pass (`design:ux-copy`); the
before and after texts are in #1054's PR.

**Review 6 (2026-11-15, player feedback relayed by the owner).** The owner's rule on text replaces review 5's "cut, do
not add": players kept finding the Seal lessons and some cards strange or unfinished, so no text is saved where it hurts
the meaning. Every sentence is complete and says who gains or loses what and why it matters; a Seal lesson is one or
two plain full sentences, never a slogan ("Strike together.", "Their capital wins the match." were wrong). Still no
number the UI shows, no duplicate pointer, natural English, one idea per sentence (P12). The rest, per chapter
(section 4): every build is two steps, why and the menu, then the item (P13: III's factory, V's road fort, like III's
barracks); the act lines name the city, not "the ring around" it (a click anywhere in its area opens the menu, section
4.3); from chapter III on no packet is lit and no unit focused (no focus phase in III and IV), a wait is a card that
says so (IV.6, IV.12); III.8 takes any stance; IV tells the rounds and no leaving a fight before the first fight; II.5,
V.1, V.3 and every Seal lesson say fully what happens (the lessons: section 4.10). The before and after texts of every
changed string are in #1059's PR.

**Review 6, pass 2 (2026-11-15, two language critics).** After #1059 two critics read every card, act line, lesson
and first-match hint against the screen: a native English editor, and a newcomer who knows no rule and checked every
stated rule against `mechanics.md`. Their high and medium findings are built in by #1062 (section 7.17): a charge is
explained where it first appears (I.4) and the warehouse is named in II.3, with the amber sign; one term per thing
("group" for the piece on the map, never "army"; "planned order"; "bonus shot"; "take"; "recharge"); bold only for a
new term (and for the place names a card sends the player to, and the terrain words the marks in turn underline);
every card that asks for an order has an act line that names both clicks; no slogan intro; the rules a card states are
the rules of `mechanics.md` (DEC-48 item 2: gathering costs half a move per group, rounded up; DEC-32: an enemy plan's
bonus is hidden until the fight starts; the price of a plan is that the enemy sees where it goes); IV says in one plain
sentence why the head-on attack failed, and its first lesson says it too. The spelling stays British, as most of the
client's own words ("Colour", "cancelled", "Defence").

**Attention review (2026-11-16, approved by the owner 2026-11-18: "we fix the tutorial as the agent recommends").** A
review of a new player's attention measured the tutorial at 2,140 words, a quarter of them the Seal's lessons, almost
all a second telling of a card read a minute earlier, and found Continue cards in a row before the first order (IV
opened with three), a card that paused the player's own order (IV.10) and two that vanished before they could be read
(V.3, IV.12). The owner's decisions, built in by #1075 (section 7.18):

1. **The Seal keeps the result only:** the seal, "Chapter N · name", "Complete", chapter IV's VP line when the clock
   decided it (a result, not a lesson), "All chapters" and "Replay chapter". The 24 lessons go (section 4.10).
2. **Repeated cards and sentences go**, whole: I.3 (capacity: chapter I never shows a place over its ring; the first
   match's hint H2 explains it when it first happens, section 5), IV.2 merged into IV.1, IV.3 into IV.4, IV.12 (the
   refill wait, on screen for 3 s), A1.4 (the fight it commented on was on screen); a repeated sentence of III.3, III.7,
   III.8's act line, IV.11, A2.2 and A3.2; the intros of II, III and A2 stop repeating the goals or the first card.
3. **Three pauses change:** IV.10 and V.2 comment while the game runs (no pause), V.3 waits for Continue (it explains
   the fight just watched and was replaced 2.8 s after it showed).

Still in force: every sentence that stays is complete (review 6); a card and a sentence are cut whole, never clipped
into a fragment. Not decided, left as it is: II and Advanced 2 ask for one order each (a scenario change). In words
(the intro, the cards a player sees with their act lines, the Seal): 2,128 to 1,431 (-33%), Continue and Next 24 to
20; the table per chapter is in #1075's PR.

**Round 7 (2026-12-29), the chapter screens [accepted, implemented: #1104].** The owner answered a schematic
of the two screens: **form А on every screen**. Sections 3 and 8 describe the result.

1. **The chapter result (Seal):** `Next chapter` is the primary button, beside it `All chapters`, and a small third
   button, `Play again` (not `Replay`: a replay is a recording elsewhere in the game). After V the primary is
   `First match` (just unlocked), or `All chapters` if it was already played. After the last Advanced chapter the
   primary is `All chapters`. Replaces round 4, item 4.
2. **The chapter select (Charter):** the road of seals on top, the chosen chapter's goals and map crop below. A locked
   chapter shows both dimmed, with a lock on `Start`. On a phone the seals are a list and the chosen one opens in place.
   `First match` is locked until chapter V is done, and its button on every chapter goes; before that a bot is played
   from the main menu. A player who has already played the first match keeps it open. Replaces round 5, item 1, "Skip
   everywhere", the "player may go to the first match after any chapter" of round 2 and the "open from the start" of Q8.
3. **No captions under the seals** (`After N`, `Next`, `Done`, `Played`, `Optional`, `Any time`): the seal says it. The
   states stay in the accessible names.
4. **No intro screen (Sheet):** `Next chapter`, `Start` and the entry popup's `Start the tutorial` (chapter I) begin
   the chapter at once; the goals and the map crop move into the chapter select.

The look of both screens on every size and their movements: `ui-style.md`, section 95 (mockup
`mockups/chapter-screens.html`; **accepted: Slab, the owner, 2026-12-29**).

---

## 2. What is taught, and where

The list is the main ruleset `mvp-7` as of 2026-11-13. "Field" is where the number on screen comes from: a
`ruleset_public` field of the match (the rules the match plays, map tempo applied, `gow_server.ws` sends
`RulesetPublic.from_ruleset(match.rules)`), or a field of the player's own view. Numbers are never typed into a string
(`AGENTS.md` 7.1). Since round 4 no card quotes a ruleset number (section 4.0): what a beat needs is on the HUD, a
menu or a mark, and the `ruleset_public` fields are what the rules reference (section 6) quotes. "Where" is the beat
that explains the rule; nothing of it is on screen or in a text before that beat.

| # | Rule (as the player meets it) | Source | Where | Field |
|---|---|---|---|---|
| R1 | A group is units; the number on the helmet is how many | mechanics 3; ui-style 9.5 | I.1 | none |
| R2 | Moving: select a group, click a place; cancelling an order turns a marching group back | DEC-20 item C | I.2, I.5 (the cancel offered, not required) | none |
| R3 | A place holds only so many units: its capacity | DEC-20 item D; DEC-22 | Hint H2, when it first happens (I.3 until #1075) | `NodeView.capacity` |
| R4 | Taking a place costs a charge; the helmet's fill shows the charges | DEC-38; ui-style 9.5 | I.4 | `capture.charge_cost` |
| R5 | You see only the places next to your groups; open ground exactly, a forest as a range, mountains least | DEC-21; DEC-35 | I.6 | `vision.by_terrain` (no number in the text) |
| R6 | Units are fast on plains, normal in forest, slow in mountains (each place's zone) | mechanics 4 (speed by terrain zones) | I.7 | `terrain.speed_pct` (no number in the text) |
| R7 | CP pay for orders and come back at a flat rate up to a cap | DEC-02; DEC-44 | II.1 | `cost.move`, `cp.per_period`, `stances.cp_period_ticks`, `cp.cap` |
| R8 | The capital makes charges; the roads carry them toward the front by themselves | DEC-41 items 2, 9; DEC-43 item A; DEC-50 | II.2 | `stances.capital_period_ticks` |
| R9 | Each place stores charges in its warehouse (the diamonds under it); units standing there fill up from it; the amber sign means they wait for charges | DEC-41 item 13; DEC-43 item C | II.3 | `NodeView.warehouse_cap` |
| R10 | A place cut off from the capital gets no charges; without a factory its units starve after a grace (with one they do not, but the factory stops: the rules reference) | DEC-43 item H; DEC-19 | II.5 | `NodeView.starve_in` (the countdown mark; no number in the text) |
| R11 | A factory makes charges like the capital; it is paid in charges, first from the warehouse, then by the units standing there; the top bar counts factories, at most a few | DEC-41 items 2, 7; DEC-47 | III.3, III.5 to III.7 | `factory.cost`, `stances.capital_period_ticks`, `factory.max` |
| R12 | A barracks lets a city recruit, paid the same way; a recruit costs CP and arrives empty | DEC-26; DEC-41 item 7; DEC-25 | III.1, III.2, III.4 | `city_upgrades.barracks_charges`, `cost.recruit`, `recruit.unit_ticks` |
| R13 | Stances: Economy more charges and fewer CP, War the other way, Balance between; free | DEC-44; DEC-47 | III.8 | `stances.*` (no number in the text) |
| R14 | In a fight a charge is a shot; two shots cancel each other; a shot that meets none kills a unit, empty ones first; a capture after the fight still costs a charge, so 3 charges cannot take a place of 2 charged defenders | DEC-07 rules 1 to 3; DEC-38 | IV.1, IV.4, IV.5 (the head-on attack bounces, review 5) | none |
| R15 | A planned order costs as much as an ordinary one, waits and gathers +1 bonus shot per warehouse charge at a fixed pace, then sets off; bonus shots fire first; the enemy sees where, never how strong | DEC-41 item 10; DEC-48; mechanics 5; `AGENTS.md` 4.4 | IV.7 to IV.10 | `cost.planned_move`, `orders.plan_ticks_per_bonus` |
| R16 | A fight runs in rounds, one shot a side a round | DEC-24 items B, F1; DEC-32 | IV.1 (with the shot, before the first fight; #1075), IV.8 (bonus shots first) | `combat.round_ticks` |
| R17 | No retreat: a group in a fight stays until it ends; groups that arrive join it | DEC-40; DEC-24 item D | IV.4 (with the head-on attack, before the first fight; #1075; that groups arriving join is shown by V.6 and Advanced 1) | `combat.retreat` |
| R18 | Winning: the enemy capital wins at once; otherwise every 30 s each city gives VP (the gilt number at the upper right of the city, ui-style 9.5) and more VP wins when the clock runs out | DEC-03 | IV.11 (the chapter's own clock of one minute, review 5) | `victory.vp_period_ticks`, `match_ticks`; `View.vp_gain` |
| R19 | Terrain helps or hurts only the defender of a place that has a charged unit: mountains a bonus shot, plains burn a charge at contact, forest nothing; the chevron by a helmet shows it | DEC-07 rule 1; DEC-45 | V.1 (before the fight, review 5) | `combat.terrain_defense_mod`; `NodeView.terrain_mark` |
| R20 | A road fort costs CP, works after a build time, and takes a charge per started 3 units from an enemy crossing it toward its place; a capture destroys it | DEC-43 item D | V.4 to V.7 | `fort.cost`, `fort.build_ticks`, `fort.toll_units`, `fort.toll_charges` |
| R21 | A group order: several groups, one order; to an enemy place they arrive in one tick (full price), to an own place they rally (half price) | DEC-48 items A to E | Advanced 1 | `cost.move`, `group_order.rally_pct` |
| R22 | (the rally point of DEC-48 item H: switched off, #1099, not taught) | | | |
| R23 | Over its capacity a place loses a unit at a fixed pace | DEC-12 | Hint H2 | `capacity.attrition_ticks`; `NodeView.attrition_in` |
| R24 | Bigger maps are faster: the economy periods scale with the node count | DEC-46 | Hint H1 | the periods of `stances.*` of that match |
| R25 | The front is the own places that touch an enemy place; every own place with room calls the nearest spare charges from behind it, the front first; a place with an army short of charges calls before the others; one charge per road and direction per dispatch; charges go only along roads between own places, and a capture of either end loses what is on the road; a capture moves the front at once | DEC-43 items A5 to A7, A11, I1, M1 to M6; DEC-50 | Advanced 2 | `supply.dispatch_ticks`, `supply.speed_pct` (no number in the text) |

Staged by no chapter (of these the rules reference of section 6, five sections since #1096, keeps the supply nuances
and the engagement zone, but not the splitting, the buildings seen or the evening along the front): splitting a group (a click on a target the group is too big for opens the split menu with the size that fits),
the engagement zone (DEC-37), enemy buildings seen from a neighbouring place (DEC-31), and the supply nuances Advanced 2
does not stage: a full factory sends its new charge to the nearest room (DEC-43 item M8), a building being paid and a
gathering plan call like a tired army (items A4, J), a factory cut off from the capital stops (item H2) while its
pocket does not starve (item H3), the front
before contact is the places farthest from the capital (item I2), along the front charges move only away from the
capital (item L2).

---

## 3. The screens and the flow

```
first entry (no tutorial progress, no match) ─> main screen + popup ─┬─ Start the tutorial ─> chapter I
                                                                      └─ Not now ───────────> main screen
                                                                         ("Don't show again" ticked: never again)
"?" > Tutorial (any time) ─> Charter (chapter select)

Charter ─> Start: any open chapter (I ... V; Advanced I and II after V) ─> the chapter ─> Seal
        ─> Play: the first match (after V)
        ─> the main menu (the brand in the top bar, or the arrow of the narrow bar)

Seal ─┬─ Next chapter ─> the next chapter on its road at once; after V: First match
      ├─ All chapters ─> Charter, on the next chapter
      └─ Play again ───> the same chapter
```

| Screen | What is on it | Comes from | Goes to |
|---|---|---|---|
| **Popup (first entry)** | over the main screen, the stone dialog of the client (the stone window of `theme/primitives.css` on a dim that keeps the main screen in view, as the walkthrough's E.1; PR 2, section 7.11): eyebrow "How to play", title "New to the game?", one line "A short tutorial teaches the basics, one chapter at a time.", "Start the tutorial" (primary), "Not now" (secondary), the checkbox "Don't show again" | the main screen of an entry (section "Entry") | chapter I, the main screen |
| **Chapter** | the match screen with only the unlocked HUD (section 4, "Shown"), the hint card (Leader), the goal mark (Compass); no start banner (beat 1 takes its place); the exit button reads "Leave the chapter" | the popup; Charter; the Seal of the chapter before it | Seal, or Charter (leave) |
| **Result (Seal)** | a stone window over the chapter's last moment: the seal in ivory, "Chapter N · name", "Complete", chapter IV's "Time ran out, and you won on victory points." when its clock decided it; "Next chapter" (primary), "All chapters" (secondary) and a small "Play again". After V the primary is "First match" with its star, or "All chapters" when it was already played; after the last Advanced chapter "All chapters" | the goal of the chapter | the next chapter, the first match, Charter, the chapter again |
| **Chapter select (Charter)** | the client's top bar over a stone sheet: the road of seals I to V ending at the first match, the Advanced road leaving after V to its two seals. A seal shows its state without a caption (done, open, next, locked, chosen: `ui-style.md`, section 95). The chosen seal and its chapter are one slab: eyebrow and length, name, one line, the goals, a crop of the chapter map with the goals ringed, then Start (Play again, Play) and "Rules". A locked chapter is dimmed, says "Opens after ..." and has a lock on Start. A main chapter opens when the one before it is done, the Advanced chapters and the first match when V is done (Q8); a first match already played stays open. On a low window the list stands beside the chapter, on a phone the chosen chapter opens in the list | "?" on the main screen; "All chapters"; a chapter left or lost | any open chapter, the first match, the rules reference, the main menu |
| **First match** | a normal bot match (`@easy`, `narrows`) with the full HUD and the hints of section 5 | Charter | the normal result screen |
| **Rules reference** | one page of short rules with live numbers (section 6) | Charter | back |

**Entry** (round 5). The popup shows on the main screen of an entry (the first time the main screen appears after the
app loads) while all of these hold: the account's progress has no done chapter and `firstMatch` false, `offerOff` is not set
(section 7.8), and the player has played no match (the profile's count; a guest and an account alike, Q3). "Start the
tutorial" begins chapter I at once; "Not now" or Esc closes it and the main screen stays as it was; with "Don't
show again" ticked either button sets `offerOff`. So a player who says "Not now" sees it again at the next entry, and
never once a chapter is done, the first match played or the box ticked. It never starts a match and never blocks the
main button: nothing is forced. The tutorial stays under "?" > Tutorial.

**Skip everywhere.** The popup has "Not now"; a chapter has "Leave the chapter" (the exit dialog, worded like the
match's: eyebrow the chapter, title "Leave the chapter?", "You can come back at any time, but the chapter will start over.", buttons
"Leave the chapter" and "Keep playing" (primary); leaving goes to Charter, nothing is lost: a chapter always restarts
from its start). Before the first match opens, a bot is played from the main menu. Playing a chapter again is a fresh
match every time.

**A start** (round 7). "Start", "Next chapter", "First match", "Play again" and the popup's "Start the tutorial" make the
match at once: the button reads "Starting…" and nothing else on the screen can be pressed. When the match cannot be made
(the server is full, the network, another match still runs) the screen stays with a line that says why, and every way is
open again; a request without an answer is given up after 20 s.

**After any chapter** (round 7). "Next chapter" goes on without the chapter select; "All chapters" goes to Charter, where
the next chapter is chosen and, after a chapter done for the first time, its seal is pressed and the road opens. A
chapter left or lost on the way comes back to Charter with that chapter chosen. After the first match the tutorial counts
as finished (`firstMatch: true`); the Advanced seals stay on Charter.

---

## 4. The chapters

### 4.0 Common rules

- **Ruleset** `mvp-7` unchanged, with its map tempo. The chapter maps have 6 to 9 nodes, so the clamp `min_pct = 50`
  doubles the economy periods: the capital (and every factory) makes a charge per 40 s in Balance (20 s Economy, 80 s
  War), CP come 0.5 per 10 s in Balance (20 s Economy, 8 s War). No card quotes these numbers (round 4); the HUD shows
  what the chapter plays, and the first match plays its own (hint H1). The one exception is the starting CP: a
  chapter may start at another `cp.start` (`cp_start`, section 7.3); chapter I starts at the cap, `cp.cap`, so the
  hidden CP never refuse an order.
- **The player is player 0**, the scripted opponent player 1 (the map's `capital_of` decides it). Balance
  (`economy.start_stance`).
- **Every text is final copy** for `t()` (keys `tutorial.<chapter>.<beat>`, the action `tutorial.<chapter>.<beat>.act`),
  English only (`AGENTS.md` 7.4); key names in braces come from the player's bindings (`keyLabel`), a place name (H2)
  from the view, never typed in. The walkthrough shows them with the default keys.
- **A beat** is one hint card: it shows when its trigger fires and stays until the next beat's trigger. Triggers are
  facts of the player's own projected data (section 7.5): the chapter start, an event, the acceptance of the player's
  own command, a field of the player's view, a delay, "Continue" on the card before, or (client only) a selection.
- **A card speaks only about what the player sees** (review 4, P1, #1047). The map is drawn two ticks behind the
  newest snapshot, so a card shown at its trigger's tick came before the map had drawn it (I.4 over an army still on
  the road). A card now shows only once the map has drawn the tick its beat began (`TutorialMsg.tick`), and while a
  chapter waits at a card the map plays out to the newest snapshot. A beat whose card names something the map
  animates over time begins a few ticks after its trigger (`after`, section 7.3): a capture 12 ticks (its flood, 1 s),
  a round of a fight 10 (its shots), a capture after a fight 25 (the last shots, the winner's walk in, the flood).
- **A card goes once the player did what it asks** (review 4, P2): after the click on a stop, or once the orders it
  asks for stand (`acts`, one by default; a cancel takes one back, so I.4 comes back when the army is called back). Its
  marks go with it: no text and no mark stands while the player's own army walks. The one exception is accepted (IV.6,
  which says to wait while the group goes back and recharges); a text about an enemy march may stand (II.5, V.1).
- **The kinds of step** of chapters I to V (#1092): an **order** (the game stands still until the order is given; a
  step with two or three clicks keeps one text, and the highlight moves to the next thing to click: `click` in section
  7.3); a **stop** (the game stands still until a click anywhere); **no stop** (the game runs, the text stands from its
  moment to its end: `until`, `lasts`). A stop is made only where there is something to look at.
- **A click on a named place** (#1145): while the next click of a step is a city's menu, anything of that city (its
  circle, the helmet standing in it, its name, its signs, its area) opens the menu, which a second click keeps open;
  while it is a group, the same places select the own group there. What was selected or open before is let go, so a
  wrong click never blocks the step. A Shift+click on any of them picks the group there, and at A1.2 either of the two groups is such a place. Outside chapters a click
  means what it always means.
- **A click anywhere goes on** (#1092): the last line of a stop is "Click anywhere to continue". A click, Enter or Space
  goes on and does nothing else: it selects no group, opens no menu, gives no order and starts no drag of the map. A
  click within 350 ms after the card came does not count (it was meant for something else). The buttons that are no part
  of the game (leave, sound, settings) keep working and do not go on, and an open menu (the stance) is used or closed first.
- **The picture of a stop** (#1092): a stop inside a fight holds the game but not the picture: the map runs on for the
  few ticks of `still`, so the shots of the round the card speaks of have been fired when the card comes, and then it
  holds there.
- **A focus phase** (review 4, P5; since #1092 only in Advanced 2, a chapter about supply)
  follows a card that explains how charges or CP are made or carried: for a set
  number of ticks the game runs with no card, the map is dimmed but for the places, roads and warehouse rows that
  make and carry them (a HUD piece by its outline), so the player watches it happen; then the next card. Its length is
  what must be seen: at least one CP income, one delivery, one refill. It is a beat of its own (`<n>W`, after beat
  `n`) without a card, a text or a step lozenge.
- **A build in one card** (#1092, replacing review 6's two steps): the card says why and names both clicks ("Click on
  Fernhill, then choose Barracks"), and the mark moves from the city to the item of its open menu (III.1, III.3, III.5,
  V.4, III.7 with the stance menu). A click in the land of a city opens its menu (section 4.3, "The click target").
- **Complete sentences** (review 6, P12; owner 2026-11-15; #1092): one short full sentence at the moment the rule is
  seen on the map, never cut so far that the meaning suffers. Still no number the UI shows, no
  duplicate pointer, one idea per sentence. A cut (#1075) takes a whole card or a whole sentence, never a clause.
- **The element a card names is lit itself** (review 4, P3): the figure of the room (no chapter since #1075), the warehouse row
  under a place, the count under a group ("1-2"), each in an ivory rim; a Compass ring around the place never covers
  them.
  The goal mark follows the beat. **One idea per card**, in a sentence or two of plain English: what it is and how it
  looks on screen. **The action line** (under a rule, italic, with the key or mouse glyph) is there only when it tells
  the player something the card and the screen do not, what to click or press: never "watch" or "look at" (the Compass
  mark points), never a repeat of the card; a target is named "Click on <place>" (round 5). **No number** the HUD, a
  menu or a mark shows, and none a newcomer does not need (round 4).
- **Terrain areas** (#1092, replacing the marks in turn and their pages; I.7): a beat may name several terrains
  (`areas`): the area of each (the territory cells of its places) is outlined with its label over its first place, all at
  once, for as long as the card stands. No page, no "Next"; slides are gone too.
- **Shown (`ui`).** A chapter starts with the HUD of the chapters before it, and its beats unlock more (section 4.9,
  the table). A piece not yet unlocked is **hidden**: a top-bar piece, a map mark, a tooltip line. An item of a menu
  the player can open (the city menu, the group menu) whose concept is not unlocked, or whose command the beat does
  not allow, is **shown locked**: dimmed, its icon only (no price, no key), a small lock, no hover; the same for an
  unlocked top-bar control the beat does not allow (the stance chip in chapter IV). The first match shows everything.
- **Allowed (`allow`).** Each beat lists the commands it allows, with their places (a move from where to where, a build
  where, how many). Selecting, the camera, the help and leaving are always allowed. Anything else is disabled in the
  client (a click on a target that is not allowed does nothing but pulse the card's action line) and refused by the
  server (section 7.6). A beat triggered by a selection keeps the `allow` of the beat before it.
- **Paused (`pause`).** A card that explains pauses the simulation at the end of the tick its trigger fired:
  - `continue`: a stop; the simulation resumes on a click anywhere and the card goes (review 4, P2; a failure card that
    asks for an order stays until it is given);
  - `action`: the card asks for a command; the simulation resumes when the server accepts the first allowed command of
    the beat, so the player is never rushed and nothing happens behind the card;
  - none: the simulation runs (a card that only comments on what is happening).
  Nothing on the screen says "Paused" (review 5: the card holds the player; the plate of PR 2 is gone). A pause adds
  no tick: the "Verified" ticks below are the simulation's, with the player acting on the tick after each pause.
- **Failures.** Since review 5 no chapter has a failure branch: chapter IV's ordinary attack that bounces is its main
  path (IV.1 to IV.5), the lesson of the plan shown rather than told. Every other mistake is prevented: by `allow` (no wrong target, no wrong group, a bounded number
  of cancels, recruits, orders), by `pause: action` (no time pressure: a cut-off place, a coming strike), by the chapter
  data (chapter I's capital starts with an empty warehouse, so no unexplained refill). A failure card (the format keeps
  `fails`) shows "Try again" in its head instead of the step lozenges.
- **Always allowed** (review 5, P10): what an earlier chapter taught stays usable unless it breaks the script. From
  chapter IV on the stance is allowed at every beat (`always`, section 7.3); it never ends a card's pause and counts
  against no `max`. Chapter III's stance card (III.7) takes any stance (review 6: War was locked there and players
  did not understand why); the mark suggests Economy. Recruiting and forts stay locked outside their chapters.
- **The chapter's clock** (review 5; IV.10): a beat may start a clock (`clock`); the match timer then shows the time
  left to it until the chapter ends, and when it runs out before the goal, the chapter ends as won by VP (the Seal says
  so). Only chapter IV has one.
- **A beat that fires with the goal** (A1.5) would be hidden at once by the Seal: when the goal holds, the client keeps
  the last frame and that card as a stop, and shows the Seal on the click. Other chapters go to the Seal
  at once.
- **In the rules reference** whole seconds are written without a decimal ("20 s", not "20.0 s"), CP with one ("0.5 CP").
- **The intro** of each chapter: the sentence and the goals below (**Intro**, **Goal**).
- **The map world** is 1200 x 700 world units (a 16:10 window). The maps live in `maps/tutorial/` (section 7.2); the
  map tables below are the drafts of the map files, and the roads take `travel_ticks` from their length (`round(length
  * 30 / 100)`), every border point at 500.
- **Verified** lines give the ticks of the real simulation (10 ticks = 1 s) for the commands named there, the player
  acting on the tick after each paused card.
- **Beat ids** (#1092): chapters I to V are numbered through, 1 to the number of cards. The Advanced chapters keep the ids
  of review 6, so a cut beat leaves a gap there (Advanced 1 has no A1.4); the step lozenges count the cards, not the ids.
- **Moments in words** (#1092): the tables of chapters I to V give the moment of a card in words, and the tests check it
  in words. The ticks of the "Verified" lines are what the simulation of today makes of them, not a value to keep.

The beat tables of chapters I to V: **Kind** (order, stop, no stop: above); **Moment**; **The card says** (bold as on the
card); **Action** (the italic line; a stop has "Click anywhere to continue"; "none": no such line); **Marks** (what the
Compass, a ring or an outline lights; 1, 2, 3 the clicks they belong to; "subject" is what the card keeps clear without
lighting it); **Allowed** (the commands besides selecting, the camera, help and leaving); **Unlocks** (the `ui` pieces the
beat adds, section 4.9). The tables of the Advanced chapters have **Trigger** and **Pause** (`continue`, `action`, or
none) instead.

### 4.1 Chapter I: Units and movement (about 1 minute)

**Intro:** "Learn to march, to take cities and provinces, to call an order back, and to see what lies around your group." **Goal:** take Ashford, Elmstead and
Fordham.

**Map `tut-move`** (9 nodes; units/charged; stock is the warehouse at the start):

| Node | x, y | Terrain | Kind | Owner | Units | Stock |
|---|---|---|---|---|---|---|
| Highhold | 190, 350 | mountains | capital | you | 3/3 | 0 |
| Ashford | 370, 270 | plains | province | none | | |
| Elmstead | 540, 160 | forest | small city | none | | |
| Fordham | 560, 410 | plains | medium city | none | | |
| Reedwick | 360, 520 | forest | province | none | | |
| Kestrel | 780, 290 | plains | small city | enemy | 2/2 | |
| Thornby | 760, 540 | forest | province | none | | |
| Brackenfold | 760, 90 | mountains | small city | enemy | 1/1 | |
| Stormcrown | 1010, 330 | mountains | capital | enemy | 3/3 | 6 |

Roads (travel ticks): Highhold-Ashford 59, Highhold-Reedwick 72, Ashford-Elmstead 61, Ashford-Fordham 71,
Reedwick-Fordham 68, Elmstead-Kestrel 82, Fordham-Kestrel 75, Fordham-Thornby 72, Elmstead-Brackenfold 69,
Kestrel-Stormcrown 70, Thornby-Stormcrown 98, Brackenfold-Stormcrown 104.

**Chapter data:** `cp_start` = `cp.cap` (5 CP: the three orders of the chapter, and the optional cancel and order again
of I.4, never meet a refusal while CP are hidden). The army is 3 units, all charged, and the capital's warehouse starts
**empty**: the three captures spend the army's three charges, and no charge reaches it during the chapter (the capital's
first charge comes at 40 s and stays in its warehouse), so the helmet's fill only drops, as I.3 says. 3 units fit a
province (capacity 3), so no split comes up (splitting is left to the client's own tip, R-list note). Kestrel (plains)
and Brackenfold (mountains) are the two enemy towns the player sees from Elmstead (forest): one as a range, one as "an
enemy is there" (I.6); from Fordham (plains) Kestrel is exact (I.8).

**Shown at the start:** the map, the top bar's sound, help and Leave. Nothing else (section 4.9).

| Beat | Kind | Moment | The card says | Action | Marks | Allowed | Unlocks |
|---|---|---|---|---|---|---|---|
| I.1 | order | at the start | "This is your **group**. The number shows how many units it has." | "Click on the helmet" | the group at Highhold | move Highhold to Ashford |  |
| I.2 | order | the group is selected (UI) | "Send it to **Ashford**." | "Click on Ashford" | Ashford, the order arrow Highhold to Ashford | as before |  |
| I.3 | stop | Ashford is taken and the fill of the helmet has dropped | "Taking a place costs one **charge**. The fill of the helmet shows how many units still have one." | "Click anywhere to continue" | none; subject: the group in Ashford | none |  |
| I.4 | order | after the click | "Now take the city of **Elmstead**." | "Click on your group, then on Elmstead. To turn back on the way, press {cancel_key}" | 1 the group in Ashford; 2 Elmstead, the order arrow | move Ashford to Elmstead; cancel that order (once), then move again |  |
| I.5 | stop | Elmstead is taken | "You see only the places next to your group." | "Click anywhere to continue" | Ashford, Kestrel, Brackenfold | none |  |
| I.6 | stop | after the click | "From a **forest**, you see only a range for enemy units, and in the **mountains** only that an enemy is there." | "Click anywhere to continue" | Kestrel, Brackenfold | none |  |
| I.7 | order | after the click | "Plains are fast to cross, forests are slower, and mountains are the slowest. Take **Fordham**." | "Click on your group, then on Fordham" | the terrain areas: plains (Ashford, Fordham, Kestrel), forest (Elmstead, Reedwick, Thornby), mountains (Highhold, Brackenfold, Stormcrown); 1 the group in Elmstead; 2 Fordham, the order arrow (through Ashford) | move Elmstead to Fordham | terrain mode (`{terrain_key}`) |
| I.8 | stop | Fordham is taken and the number in Kestrel has become exact | "From the **plains**, you see exactly how many units stand in Kestrel." | "Click anywhere to continue" | Kestrel | none |  |
| done |  | Ashford, Elmstead and Fordham are yours (`NodeView.owner` of each) and no stop is up | Seal |  |  |  |  |

I.8 stands at the moment the goal holds: the server ends a chapter only once no stop is up (section 7.5). I.1's `allow`
stays while the group walks (its order no longer matches a group that left Highhold). `{cancel_key}` is the player's
`cancel` binding (default X). With nothing selected it undoes the last order; with the marching group selected it cancels
that group's order (`help.key.cancel`): both turn the army back here. The cancel is offered on the way to a goal, never
asked for; a player who tries it turns back to Ashford, and I.4 comes back until Elmstead is taken.

**Opponent script:** none (its towns stand still).

**Verified** (`mvp-7`, `cp.start` 500): the move at tick 1: Ashford taken at 65 (the group 3/2), I.3 at 77; the move to
Elmstead at 78: Elmstead at 131 (3/1), I.5 at 143. From Elmstead the view shows Kestrel at `range` and Brackenfold at
`presence`. Fordham (ordered at 144) at 253 (3/0), I.8 at 265; from Fordham Kestrel is `exact`. CP: 5, 4 (tick 1), 3 (78),
3.5 (the income at 100), 2.5 (144), 3 (200). **With the optional cancel:** X at 99 (the group a third of the way): back in
Ashford at 119 (`group_arrived`, `back`); sent again at 120: Elmstead at 173, Fordham (ordered at 186) at 295; CP down to
1.5, never short of an order. No packet moves during the chapter (the capital's first charge comes at 400).

### 4.2 Chapter II: Map and economy (about 1 minute)

**Intro:** "Learn what pays for your orders and how your charges reach your cities and provinces." (#1075; it told the
three lessons ahead of the cards) **Goal:**
keep Westmarch supplied through Coldwell.

**Map `tut-supply`** (7 nodes):

| Node | x, y | Terrain | Kind | Owner | Units | Stock |
|---|---|---|---|---|---|---|
| Highhold | 170, 360 | mountains | capital | you | | 6 |
| Millbrook | 380, 500 | forest | medium city | you | 2/2 | |
| Coldwell | 520, 320 | plains | province | you | | |
| Westmarch | 660, 150 | forest | small city | you | 3/0 | |
| Ridgeway | 790, 420 | plains | small city | enemy | 1/1 | |
| Brackenfold | 900, 150 | mountains | province | enemy | | |
| Stormcrown | 1040, 330 | mountains | capital | enemy | 2/2 | 6 |

Roads (travel ticks): Highhold-Millbrook 76, Highhold-Coldwell 106, Millbrook-Coldwell 68, Coldwell-Westmarch 66,
Coldwell-Ridgeway 86, Millbrook-Ridgeway 125, Westmarch-Brackenfold 72, Ridgeway-Stormcrown 80,
Brackenfold-Stormcrown 68.

Westmarch starts with 3 empty units, so the player watches the roads fill them. Its only road home runs through
Coldwell, so a raid on Coldwell cuts it off. No order is allowed before the cut, so no fight happens in this chapter
(fights are chapter IV).

**Chapter data:** `cp_ticks_start` = 70 (review 5): the player's CP progress starts 70 ticks into its period (100 ticks
in Balance on this map), so the first CP income comes at tick 30, 3 s after the click on II.1, whose text says that they
come back.

**Shown at the start:** chapter I's, plus the CP gauge and the notices (toasts).

| Beat | Kind | Moment | The card says | Action | Marks | Allowed | Unlocks |
|---|---|---|---|---|---|---|---|
| II.1 | stop | at the start | "Every order costs **command points**. They come back over time." | "Click anywhere to continue" | the CP gauge | none | CP gauge, notices |
| II.2 | no stop | from the first charge that leaves the capital, for a few seconds (`lasts` 85) | "Your **capital** makes charges, and your roads carry them to your places." | none | none; subject: Highhold, its two roads, the road to Westmarch | none | charges on roads |
| II.3 | stop | the first charge has reached Westmarch | "Charges go into the **warehouse** of a place, and the units there take them from it." | "Click anywhere to continue" | the warehouse row of Westmarch | none | warehouses |
| II.4 | no stop | a second after the click, until the group in Westmarch is full (or the raid comes) | "{warn_sign} means that a place is still waiting for charges." | none | the warning sign at Westmarch | none |  |
| II.5 | no stop | an enemy group is on the road to Coldwell, until it has taken it | "The enemy is marching on **Coldwell**. All charges for Westmarch pass through it." | none | none; subject: the enemy group, Coldwell, the road to Westmarch | none |  |
| II.6 | order | the enemy has taken Coldwell, and Westmarch is cut off (`starve_in`) | "Westmarch is cut off and will soon lose the charges it has. Take **Coldwell** back." | "Click on Millbrook’s group, then on Coldwell" | 1 Millbrook's group; 2 Coldwell, the order arrow | move Millbrook to Coldwell |  |
| done |  | `node_captured` Coldwell by you after II.6 | Seal |  |  |  |  |

`{warn_sign}` in II.4 is the amber "waiting for charges" sign of the map, drawn inline in the card: the client shows it
at an own place with an empty warehouse where units short of charges stand, or at the front with nothing on the way
(`render/flowLayout.ts`, `starvingNodes`). The mark of II.4 is a ring round the sign itself, which hangs under the
helmet. #1092 dropped the focus phases of review 4: the cards that run beside the game (II.2, II.4) stand while the thing
they name happens.

**Opponent script:** at tick 200 the group of Ridgeway to Coldwell (an ordinary order); when Coldwell becomes its own,
that group goes back to Ridgeway (a step with a `when`, section 7.4).

**Verified** (`mvp-7`): the first packets leave Highhold at tick 10 (II.2, to 94); the first CP income comes at 30 (3 to
3.5 CP); the first charge reaches Westmarch at 124 (its group 3/1; 3/3 at 244), so II.3 stands at 124 and II.4 from 134.
The raid leaves Ridgeway at 200 (seen at once: II.5) and captures Coldwell at 267: Westmarch is a pocket at once
(`flow_pocket = true`, `starve_in = 100`), the raiders leave at 268; II.6 at 279. The player's order at 280 retakes the
empty Coldwell at 340, before any `starvation` (the first would come at 367).

### 4.3 Chapter III: Building (about 1 minute)

**Intro:** "Learn to build, to recruit new units, and to choose what your economy makes more of." (#1075; it listed
the goals printed under it) **Goal:** build barracks in Fernhill and recruit a unit;
build a factory in Millbrook; switch to Economy.

**Map `tut-build`** (7 nodes):

| Node | x, y | Terrain | Kind | Owner | Units | Stock |
|---|---|---|---|---|---|---|
| Highhold | 170, 350 | mountains | capital | you | | 6 |
| Millbrook | 420, 220 | forest | medium city | you | 3/3 | |
| Fernhill | 430, 500 | plains | small city | you | 3/3 | |
| Wyre | 650, 140 | plains | province | none | | |
| Lowfield | 670, 560 | forest | province | none | | |
| Ashwood | 820, 350 | forest | small city | enemy | 1/1 | |
| Stormcrown | 1040, 350 | mountains | capital | enemy | 1/1 | 6 |

Roads (travel ticks): Highhold-Millbrook 85, Highhold-Fernhill 90, Millbrook-Fernhill 84, Millbrook-Wyre 73,
Fernhill-Lowfield 74, Wyre-Ashwood 81, Lowfield-Ashwood 77, Ashwood-Stormcrown 66, Wyre-Stormcrown 133.

The warehouses of Millbrook and Fernhill start empty (only a capital keeps its stock, DEC-41 item 9), so the barracks
is paid by the units standing in Fernhill: that is the lesson of progressive payment. Fernhill starts 3/3 since review
5 (2/2 before), so its units pay the whole barracks at once and it is built 10 s later; Fernhill holds 4, so the recruit
fits.

**Shown at the start:** chapter II's (CP, notices, charges on roads, warehouses, pocket marks). The city menu shows
only the item the beat allows; the others are locked (section 4.0).

| Beat | Kind | Moment | The card says | Action | Marks | Allowed | Unlocks |
|---|---|---|---|---|---|---|---|
| III.1 | order | at the start | "Only a city with **barracks** can recruit units. Build them in **Fernhill**." | "Click on Fernhill, then choose Barracks" | 1 Fernhill; 2 the Barracks item of its menu | build a barracks in Fernhill | buildings (marks, the menu's Factory and Barracks) |
| III.2 | stop | the barracks is paid for, 2 s later (the emptied helmet and the build mark are seen first) | "A building costs charges. The warehouse was empty, so your units paid with theirs." | "Click anywhere to continue" | none; subject: the units in Fernhill | none |  |
| III.3 | order | the barracks is ready | "Now recruit a unit in Fernhill." | "Click on Fernhill and press {recruit_key}" | 1 Fernhill; 2 the Recruit item of its menu | recruit in Fernhill (once) | recruiting (the menu item, the key, the queue marks) |
| III.4 | no stop | while the unit is made (from the recruit order to `recruited`) | "The unit is ready when its helmet has all three parts." | none | none; subject: the recruiting helmet at Fernhill (ui-style, section 87) | none |  |
| III.5 | order | the unit is recruited | "A **factory** makes charges, like your capital does. Build one in **Millbrook**." | "Click on Millbrook, then choose Factory" | 1 Millbrook; 2 the Factory item of its menu | build a factory in Millbrook (once) |  |
| III.6 | stop | the factory is ready | "Here you see how many factories you have and how many you can have." | "Click anywhere to continue" | the factory counter | none | the factory counter |
| III.7 | order | after the click | "Your **stance** sets what you get more of: **Economy** gives more charges and fewer command points, and **War** does the opposite." | "Press {stance_key} and pick a stance" | 1 the stance button; 2 the Economy item of its menu | set any stance | the stance chip with its supply rail (#1067) and menu |
| done |  | `barracks_built` Fernhill, a `recruited`, `factory_built` Millbrook, a `stance_changed` | Seal |  |  |  |  |

No failure branch: every command the beats ask for is the only one allowed, and its place is fixed. III.1 says nothing
about the price: the menu and the payment marks show it. "barracks" is written without an article (round 5). Every stance
is open at III.7 (review 6); the mark suggests Economy.

**The click target (review 6).** The act line said "Click on the ring around Fernhill"; a click anywhere in the area
of a city opens its menu: `render/pick.ts` (`pickAt`) maps a click on the city circle, on a road inside its area or on
any other point of its area (the territory cell) to the city, and the order controller opens the menu of an own city
on that click (`match/orderController.ts`, `click`). The area lit on hover is the same city (`#hoverTarget`, from the
same pick), so the lit area and the area that opens the menu are one; only the helmet of a group standing there
selects the group instead (it is lit as a group). No code change: the act lines name the city ("Click on Fernhill").

**Opponent script:** none.

**Verified** (`mvp-7`): `BuildBarracks(Fernhill)` at tick 1: `build_paid` at once with `units = 3` and `owed = 0` (the
group 3/0), III.2 at 21; `barracks_built` at 101 (III.3). `Recruit(Fernhill)` at 102: III.4 stands to 130, `recruited` at
131, III.5 at 138. `BuildFactory(Millbrook)` at 139: `build_paid` at once; `factory_built` at 239, III.6 at 247.
`SetStance(economy)` at 248, the chapter ends at 249.

### 4.4 Chapter IV: Attack and fight (about 1.5 minutes)

**Intro:** "Learn how a fight works, win one with a planned order, then take the enemy capital." (review 6; it was
"Gather a bonus in the open, strike with it, then take their capital.") **Goal:** take Ashwood;
take Stormcrown, the enemy capital.

**Map `tut-attack`** (9 nodes; round 1's planned-strike map, the enemy capital now the second target):

| Node | x, y | Terrain | Kind | Owner | Units | Stock |
|---|---|---|---|---|---|---|
| Highhold | 170, 350 | mountains | capital | you | | 6 |
| Fernhold | 420, 350 | forest | medium city | you | 3/3 | |
| Wyre | 330, 150 | plains | province | you | | |
| Lowfield | 330, 560 | plains | province | you | | |
| Ashwood | 680, 350 | forest | small city | enemy | 2/2 | |
| Old Mill | 560, 110 | plains | province | none | | |
| Thornwick | 790, 140 | plains | small city | enemy | 1/1 | |
| Gullmoor | 760, 570 | forest | province | enemy | | |
| Stormcrown | 1010, 360 | forest | capital | enemy | 1/1 | 3 |

Roads (travel ticks): Highhold-Fernhold 75, Highhold-Wyre 77, Highhold-Lowfield 79, Wyre-Fernhold 66,
Lowfield-Fernhold 69, Fernhold-Ashwood 78, Wyre-Old Mill 70, Old Mill-Thornwick 70, Thornwick-Ashwood 71,
Thornwick-Stormcrown 93, Ashwood-Stormcrown 99, Ashwood-Gullmoor 70, Gullmoor-Stormcrown 98, Lowfield-Gullmoor 129.

Ashwood and Stormcrown are forest: no terrain effect, so the plan and the charges are the only difference (terrain
is chapter V; the terrain marks stay hidden). The chapter ends by itself: taking the enemy capital ends the match
(`match_ended`, `reason = capital`), or the chapter's clock runs out (review 5, below).

**Chapter data:** `always` = the stance (review 5, P10: what chapter III taught stays usable; it never ends a card's
pause). IV.10 starts the chapter's clock (`clock` 600 ticks, one minute): the match timer shows the time left to it
until the chapter ends, and when it runs out before the capital falls, the chapter is done all the same, won by VP
(the director ends it like a reached goal; the Seal says "Time ran out, and you won on victory points.").

**Shown at the start:** chapter III's (the stance chip open).

| Beat | Kind | Moment | The card says | Action | Marks | Allowed | Unlocks |
|---|---|---|---|---|---|---|---|
| IV.1 | order | at the start | "Attack **Ashwood** with your group." | "Click on your group, then on Ashwood" | 1 the group in Fernhold; 2 Ashwood, the order arrow | an ordinary move Fernhold to Ashwood |  |
| IV.2 | stop | the two groups have met and stand in line | "Each charge is one **shot**." | "Click anywhere to continue" | none; subject: the fight at Ashwood | none |  |
| IV.3 | stop | the first round | "Two shots cancel each other out." | "Click anywhere to continue" | none; subject: the fight | none |  |
| IV.4 | stop | the round in which a defender falls (the third; the second passes without text) | "A shot that meets none kills a unit." | "Click anywhere to continue" | none; subject: the fight | none |  |
| IV.5 | stop | the own group turns back | "Your group has no charges left, so it cannot take Ashwood and turns back." | "Click anywhere to continue" | none; subject: the own group on the road | none |  |
| IV.6 | no stop | while the group goes back and recharges | "Wait until your group is fully charged again." | none | none; subject: Fernhold and the road back | none |  |
| IV.7 | order | the group in Fernhold is fully charged (`group_full`) | "This time, give a **planned order**: it waits and gathers bonus shots." | "Click on your group. Point at Ashwood, hold {planned_key} and turn the wheel to +3, then click" | 1 the group in Fernhold; 2 Ashwood, the planned order arrow, the bonus number | a planned move Fernhold to Ashwood | planned orders (`{planned_key}`, the wheel) |
| IV.8 | no stop | from the first bonus shot gathered until the group sets off (`left`) | "Each bonus shot takes one charge from the warehouse." | none | none; subject: Fernhold with its warehouse and the bonus shots | none |  |
| IV.9 | stop | the first round of the second fight | "Bonus shots fire first, so your own charges stay." | "Click anywhere to continue" | none; subject: the fight | none |  |
| IV.10 | stop | Ashwood is taken; the VP rail and the clock appear | "Take the enemy capital and you win at once. If nobody does, the most **victory points** win, and every city you hold earns them." | "Click anywhere to continue" | the VP badges of the cities (subject also: the VP rail, the clock) | none | VP (rail and badges); the match clock, to the end of the chapter (`clock` 600) |
| IV.11 | order | the group in Ashwood is fully charged | "Take **Stormcrown**, the enemy capital." | "Click on your group, then on Stormcrown" | 1 the group in Ashwood; 2 Stormcrown, the order arrow | a move Ashwood to Stormcrown, ordinary or planned |  |
| done |  | `match_ended`, winner you (the capital), or the clock runs out (won by VP) | Seal |  |  |  |  |

Show, do not tell (owner decision 1 of review 5): the player attacks Ashwood head-on, the only order IV.1 allows, and the
fight itself is the lesson: three stops inside it, each on the picture it speaks of (section 7.3, `still`), then the way
back. The bounce is the main path, not a failure branch. IV.7 waits until the group is full again, so the plan gathers on
a full group. IV.8 is `optional`: an order with a bonus of 1 may leave before its card has come. IV.11 allows both orders
on the capital (owner decision 2 of review 5): the ordinary one takes it at once; a plan there finds Ashwood's warehouse
empty, so it gathers until the clock runs out and the chapter ends as won by VP (the player leads 14 to 13).

What an enemy planned order shows and hides, and that a group cannot leave a fight, left the chapter with #1092: the hints
of any match say it at the first case (section 5). The opponent's planned order to Old Mill left the script too (owner
2026-12-30): no card explained its arrow. Its group still marches there, with an ordinary order, which shows no arrow.

**Opponent script:** at tick 278 the group of Thornwick, an ordinary order to Old Mill. Nothing else. (278 is when the
old plan set off, so the group arrives at the same tick and stands where it stood.)

**Verified** (`mvp-7`): the ordinary order at tick 1: contact at Ashwood at 78 (IV.2 at 90), rounds 98 (IV.3), 118, 138
(IV.4: one defender dies), `fight_ended` at 138 lost, the group bounces home empty (IV.5 at 158, IV.6 from 159). Home and
full at 218 (IV.7); the plan at 219 with a bonus of 3: +1 at 266, 296, 326 (IV.8, 266 to 326). The enemy march from 278, Old
Mill taken at 333. Contact at Ashwood at 404; rounds at 424 (IV.9) and 444: Ashwood taken at 444, the group 3/2; IV.10 at
469 (the clock ends at 1069); full at 502 (IV.11). Ordered at 503 to Stormcrown: contact at 601, rounds 621 (cancel) and
641 (a kill), the capital taken at 641 and `match_ended` (`winner = 0`, `reason = capital`). **A plan on the capital** at
503: with a bonus of 1 it gathers at 902 and takes Stormcrown at 1041; with 2 or 3 it is still gathering at 1069, the
clock runs out and the chapter ends at 1070 (`reason = forfeit`, VP 14 to 13). **In War** (the stance open): the refill is
slower, IV.11 at 902, the capital at 1041.

### 4.5 Chapter V: Defence (about 1 minute)

**Intro:** "Watch a city in the mountains hold against a bigger group, then defend a city on the plains against an enemy planned order." **Goal:** fortify Flatford's road to
Eastfield; hold Flatford.

**Map `tut-defence`** (7 nodes):

| Node | x, y | Terrain | Kind | Owner | Units | Stock |
|---|---|---|---|---|---|---|
| Highhold | 160, 350 | mountains | capital | you | | 6 |
| Highcrag | 410, 180 | mountains | small city | you | 2/2 | |
| Millbrook | 380, 450 | forest | medium city | you | 3/3 | |
| Flatford | 600, 560 | plains | small city | you | 1/1 | |
| Ridgeway | 680, 170 | plains | small city | enemy | 3/3 | |
| Eastfield | 860, 540 | forest | medium city | enemy | | |
| Stormcrown | 1060, 330 | forest | capital | enemy | 4/4 | 6 |

Roads (travel ticks): Highhold-Highcrag 91, Highhold-Millbrook 72, Highcrag-Millbrook 81, Millbrook-Flatford 74,
Highcrag-Ridgeway 81, Flatford-Eastfield 78, Ridgeway-Stormcrown 124, Eastfield-Stormcrown 87.

Two lessons in a row: first the player watches mountains hold (Highcrag), then answers a planned strike on a plains
town (Flatford). Eastfield is a city so the group of 4 passes it (a province holds 3).

**Chapter data:** `always` = the stance (review 5, P10).

**Shown at the start:** chapter IV's without the clock (VP shown, the stance chip open; the recruit item locked).

| Beat | Kind | Moment | The card says | Action | Marks | Allowed | Unlocks |
|---|---|---|---|---|---|---|---|
| V.1 | no stop | while the enemy marches on Highcrag | "A bigger enemy group is coming for **Highcrag**." | none | none; subject: the enemy group, Highcrag and the road | none | terrain marks |
| V.2 | stop | the first round at Highcrag | "In the **mountains**, the defender gets one bonus shot." | "Click anywhere to continue" | Highcrag | none |  |
| V.3 | stop | the attacker has turned back | "The attackers ran out of charges first, so Highcrag held." | "Click anywhere to continue" | none; subject: Highcrag and the retreating group | none |  |
| V.4 | order | the enemy planned order appears | "The enemy plans to attack **Flatford**. A **road fort** takes charges from attackers who cross it." | "Click on Flatford, choose Fortify road, then click on the road to Eastfield" | 1 Flatford; 2 the Fortify road item; 3 the road to Eastfield (subject also: the warnings) | fortify Flatford's road to Eastfield | the warnings at the top; road forts (`{fortify_key}`, the menu item, the marks) |
| V.5 | order | the fort is ordered | "Now send help to Flatford." | "Click on Millbrook’s group, then on Flatford" | 1 Millbrook's group; 2 Flatford, the order arrow | move Millbrook to Flatford |  |
| V.6 | stop | the fight at Flatford starts (the burn of the plains is the tick of contact, DEC-45, #1083) | "On the **plains**, the defender loses one charge when a fight starts." | "Click anywhere to continue" | none; subject: the fight at Flatford | none |  |
| done |  | your `road_fort_built` on Flatford-Eastfield, and Flatford yours after a `fight_ended` at Flatford | Seal |  |  |  |  |

The terrain chevrons are shown from the start, before anything happens; what they mean is told in the fight, where the
bonus shot of the mountains and the charge lost on the plains are seen (the terrain table of `mvp-7`:
`terrain.defense_mod` +1 and -1, forest 0). No card says "toll". No failure branch: V.4 and V.5 wait for their commands,
so the fort always works before the strike crosses it and the help always arrives.

**Opponent script:** at tick 10 the group of Ridgeway to Highcrag (an ordinary order). At 200 the group of
Stormcrown, a planned order to Flatford with a bonus of 1. When Flatford becomes its own, that group goes back to
Stormcrown (never fires now).

**Verified** (`mvp-7`): from the start Highcrag's `terrain_mark` is 1 and Flatford's -1. The attack leaves Ridgeway at 10
(V.1), reaches Highcrag at 99; rounds at 119 (V.2; the mountain bonus, `virtual_0 = 1`), 139, 159; `fight_ended` at 159
with no losses, the attacker bounces home (V.3 at 176). The strike is planned at 200 (V.4: the planned intent is in the
view of tick 200); the fort at 201 (V.5), works at 301; Millbrook's group sent at 202, in Flatford at 267 (4/4). The strike
gathers its bonus at 258, pays `toll_paid` 2 charges at the fort's point at 384 (4 units: 2 started threes), contact at
Flatford at 415, where the plains burn a defender's charge (`burned_0 = 1`, DEC-45; V.6 at 424), the fight ends at 475
with no losses, `winner = 0`; the chapter ends at 476.

### 4.6 Advanced 1: Group orders (about 40 s)

**Intro:** "Send two groups with one order, so that they arrive together." (review 6; it was the slogan "Two
groups, one order, one arrival.") **Goal:** take Ashwood with one order for both groups.

**Map `tut-group`** (8 nodes):

| Node | x, y | Terrain | Kind | Owner | Units | Stock |
|---|---|---|---|---|---|---|
| Highhold | 170, 330 | mountains | capital | you | | 6 |
| Fernhold | 440, 260 | forest | medium city | you | 2/2 | |
| Lowfield | 230, 600 | plains | small city | you | 3/3 | |
| Wyre | 420, 80 | plains | province | you | | |
| Ashwood | 680, 330 | forest | medium city | enemy | 2/2 | |
| Thornwick | 800, 120 | plains | province | enemy | | |
| Gullmoor | 840, 580 | forest | province | enemy | | |
| Stormcrown | 1040, 350 | mountains | capital | enemy | 1/1 | 6 |

Roads (travel ticks): Highhold-Fernhold 84, Highhold-Lowfield 83, Highhold-Wyre 106, Fernhold-Wyre 54,
Fernhold-Ashwood 75, Lowfield-Ashwood 157, Wyre-Thornwick 115, Thornwick-Stormcrown 100, Ashwood-Stormcrown 108,
Thornwick-Ashwood 73, Ashwood-Gullmoor 89, Gullmoor-Stormcrown 91.

The two groups are far apart on purpose: sent one by one they would arrive 66 ticks apart and fight two lost fights.
Only the group order is allowed, so that never happens. Ashwood is a medium city (capacity 6) since review 6, pass 2 (#1062): the two groups take it
as one group of 5, which a small city (capacity 4) would lose units from while A1.5 and the Seal show.

**Shown at the start:** chapter V's (no clock), plus group selection (Shift).

| Beat | Trigger | The card says | Action | Pause | Allowed | Unlocks |
|---|---|---|---|---|---|---|
| A1.1 | chapter start | "Sent one at a time, these groups would reach Ashwood one after the other, and each would fight the defenders alone." | "Click on one of the two groups" | `action` | a group order of both groups to Ashwood | group selection |
| A1.2 | a group is selected (UI) | "One **group order** sends both so that they arrive together: the nearer group waits under an hourglass before it sets off." | "Shift-click the other group, then click on Ashwood" | (as before) | as before | |
| A1.3 | your `GroupMove` accepted (`kind = attack`) | "Fernhold waits so that both arrive together; the hourglass shows the wait." (not shown: P2, the army walks) | none | none | none | |
| A1.5 | `node_captured` Ashwood by you, 25 ticks later (the goal waits for it) | "A group order to one of your own places **gathers** the groups there instead, for half of what moving them one by one costs, rounded up to a whole CP." | Continue (it fires with the goal) | (goal) | none | |
| done | `node_captured` Ashwood by you | Seal (after Continue on A1.5) | | | | |

Review 5: A1.1 names the real problem (sent one by one the groups do not arrive at the same time; the player noted they
may still arrive close enough to fight together), and A1.5 says "gathers", not "rally", so it is not taken for a
rally point. #1075 cut A1.4 ("Arriving together, your two groups far outnumber the defenders."): it said
what the fight on screen showed and competed with the arena for its 8 s; no card stands from the order to A1.5. The
stance is open (`always`).

**Opponent script:** none.

**Verified** (`mvp-7`; #1075 without A1.4: the same ticks): `GroupMove((Fernhold, Lowfield), Ashwood)` at tick 1: both arrive at 141, one fight, Ashwood
taken at 221 (shots 4 against 2, the capture paid by the fifth charge; the group 5/0). Review 4: A1.5 and the goal at
246 (the chapter ends at 247; before: 221 and 222).

### 4.7 Rally points (removed, #1099)

The chapter `rally-points` (map `tut-rally`) left the tutorial when `recruit.rally_point` was switched off in the
played ruleset (owner, 2026-12-29; DEC-48, decision (11)). The server drops its id from a stored progress and keeps the
rest (7.8). The number of this section stays free.

### 4.8 Advanced 2: Supply distribution (about 40 s)

**Intro:** "See how your charges reach the front, then move the front forward yourself." **Goal:** take Ashwood and get your
group there recharged.

The rules (DEC-43 as it stands in `mvp-7`: items A, I, M; no leaf shift, DEC-50), in the player's words the chapter
uses: the **front** is your places that touch an enemy place; every place with room **calls the nearest spare
charges** from behind it, the front first; a place where an army short of charges stands calls before the others; a
road carries one charge each way per dispatch (every second), and only between your own places; taking either end of
a road loses the charges on it; a capture moves the front at once. The chapter shows each on the map, with the
packets and the amber sign of chapter II, and says it in one short sentence; the rest is in the rules reference (the
spill of a full factory, unpaid buildings and plans calling like an army, factories stopping in a pocket, the front
before contact).

**Map `tut-flow`** (8 nodes):

| Node | x, y | Terrain | Kind | Owner | Units | Stock |
|---|---|---|---|---|---|---|
| Highhold | 160, 360 | mountains | capital | you | | 6 |
| Millbrook | 380, 220 | forest | medium city | you | | |
| Coldwell | 370, 520 | plains | province | you | | |
| Fernhold | 610, 290 | forest | small city | you | 3/3 | |
| Lowfield | 600, 560 | plains | province | you | | |
| Ashwood | 840, 250 | forest | small city | enemy | 1/1 | |
| Gullmoor | 840, 560 | forest | small city | enemy | 1/1 | |
| Stormcrown | 1060, 400 | mountains | capital | enemy | 1/1 | 6 |

Roads (travel ticks): Highhold-Millbrook 78, Highhold-Coldwell 79, Millbrook-Fernhold 72, Coldwell-Lowfield 70,
Fernhold-Ashwood 70, Lowfield-Gullmoor 72, Ashwood-Stormcrown 80, Gullmoor-Stormcrown 82, Ashwood-Gullmoor 93.

Two branches from the capital to the front, so the player sees both fill at once and then one of them cut. Every
warehouse but the capital's starts empty (DEC-41 item 9), so the first charges visibly roll out; the capital's next
charge comes at 40 s, after the chapter's end, so nothing else moves. Fernhold's 3/3 against Ashwood's 1/1 (forest, no
terrain effect) wins in two rounds and pays the capture with its last charge: the empty army the chapter needs.

**Shown at the start:** chapter V's (no clock).

| Beat | Trigger | The card says | Action | Pause | Allowed | Unlocks |
|---|---|---|---|---|---|---|
| A3.1 | chapter start | "Your charges go to the **front** first. The front is every city or province of yours that has a road to an enemy place." Marks: Fernhold, Lowfield | none | `continue` | none | |
| A3.1W | Continue on A3.1 | focus, 30 ticks: Highhold, the roads to Millbrook and Coldwell, Fernhold and Lowfield | | | as before | |
| A3.2 | Continue on A3.1, after A3.1W | "Each place with room in its warehouse draws charges from the nearest place behind it that has some to spare." Mark: the road Highhold-Millbrook (#1075: "A road sends them one after another, never all at once." went; the focus phase right after it shows it) | none | `continue` | none | |
| A3.2W | Continue on A3.2 | focus, 40 ticks: Highhold, the road to Millbrook, Millbrook | | | as before | |
| A3.3 | your `packet_lost` (or the enemy takes Lowfield), 12 ticks later | "The enemy took **Lowfield**, and the charge on the road to it was lost. **Coldwell** now has a road to the enemy, so it has become your front on that side." Marks: Lowfield, Coldwell | none | `continue` | none | |
| A3.3W | Continue on A3.3 | focus, 50 ticks: Coldwell, the road Millbrook-Fernhold, Fernhold | | | as before | |
| A3.4 | Fernhold's warehouse is full (`NodeView.warehouse = warehouse_cap`) | "Fernhold's warehouse is full. Take **Ashwood** to move your front forward." Marks: 1 Fernhold's group; 2 Ashwood (#1145) | "Click on your group in Fernhold, then on Ashwood" | `action` | move Fernhold to Ashwood | |
| A3.5 | your first `packet_sent` to Ashwood | "**Ashwood** is your new front. Your group there has no charges left, so it is recharged first, and Fernhold passes its charges on to it." Marks: Ashwood, the road Fernhold-Ashwood | none | `continue` | none | |
| A3.5W | Continue on A3.5 | focus, 100 ticks (the goal ends it): Ashwood, Fernhold, the roads Millbrook-Fernhold-Ashwood | | | as before | |
| done | your group in Ashwood is full (`charged = units`) | Seal | | | | |

No failure branch: A3.4 allows only the attack that wins, and nothing else is allowed but the stance (`always`,
review 5). A3.4 says what moving the front means (review 5: "Now move the front" was not understood). A3.5 pauses since review 4
(it did not): the packets it talks about move in the focus phase after it, with no text over them.

**Opponent script:** at tick 20 the group of Gullmoor to Lowfield (an ordinary order). Nothing else.

**Verified** (`mvp-7`): at tick 10 the capital sends one charge to Millbrook and one to Coldwell (Fernhold and
Lowfield call it, the nearest stock), at 20 and 30 one more each to Millbrook (one per road per dispatch; beat A3.2 at
30, at the end of A3.1W after Continue at tick 0: four packets on the roads; the draft said 31). Coldwell passes its charge to Lowfield at 70; the raid takes Lowfield at 83 and that
packet is lost (`packet_lost`; beat A3.3 at 95 since review 4, 83 before); from 120 Coldwell is a leaf (`front_dist` 0). Millbrook passes three
charges to Fernhold (sent at 70, 80, 140): Fernhold full at 188 (A3.4). The order at 189: contact at Ashwood at 258,
rounds at 278 (one shot each, cancelled) and 298 (the defender dies), Ashwood taken at 298 with the group 3/0 (the
capture paid by its last charge; `warehouse_lost` of the enemy's 3). Fernhold sends to Ashwood at 300 (A3.5), 310, 350
and 360, Millbrook refills Fernhold at 310; the group is 3/1 at 346 and full at 396 (the goal).

Review 6 keeps the focus phases of this chapter, though no other chapter after II
has one: lighting the charges as they move is how it shows its subject, the flow (the player's point "no lit supply
after chapter II" was about chapters that teach something else).

### 4.9 What is shown when (`ui`)

The HUD and map pieces a beat can unlock (section 7.7 names them in code). "From" is the beat that unlocks it; a later
chapter starts with it. "Locked" is shown but disabled (section 4.0).

| Piece (`ui` flag) | What it covers | I | II | III | IV | V | A1 to A3 |
|---|---|---|---|---|---|---|---|
| always | the map (places, roads, owners, fog, ground), groups and their helmets, the capacity rings, names; select, camera, help (`?`), sound, Leave | on | on | on | on | on | on |
| `terrainMode` | the terrain mode (`{terrain_key}`) and its banner | from I.7 | on | on | on | on | on |
| `cp` | the CP gauge; every CP price (menus, tips, the order ghost) | | from II.1 | on | on | on | on |
| `notices` | the toasts of events | | from II.1 | on | on | on | on |
| `supply` | charges on roads; the pocket and starvation marks (when they happen) | | from II.2 | on | on | on | on |
| `warehouse` | the warehouse diamonds, the amber "waiting for charges" sign, warehouse lines in tips | | from II.3 | on | on | on | on |
| `buildings` | building marks on cities, builds under way, the Factory and Barracks items of the city menu | | | from III.1 | on | on | on |
| `factories` | the factory counter of the top bar | | | from III.6 | on | on | on |
| `recruit` | the Recruit item and key, the queue marks | | | from III.3 | locked | locked | locked (A2: allowed) |
| `stance` | the stance chip and its menu (`{stance_key}`) | | | from III.7 | on (`always`) | on (`always`) | on (`always`) |
| `planned` | planned orders (`{planned_key}`, the wheel, the bonus pill) | | | | from IV.7 | locked | locked |
| `vp` | the VP rail, the VP badges of cities | | | | from IV.10 | on | on |
| `clock` | the match timer (in IV the chapter's clock) | | | | from IV.10 to the end of IV | | |
| `terrainMarks` | the terrain chevrons of defenders (DEC-45) | | | | | from V.1 | on |
| `alerts` | the warnings at the top (attacks on you, `{alert_key}`) | | | | | from V.4 | on |
| `fort` | road forts (`{fortify_key}`, the menu item, the marks) | | | | | from V.4 | locked |
| `groupSelect` | Shift-click and Shift-drag selection | | | | | | A1 |
| `rally` | the rally point item and key (no chapter shows it since #1099) | | | | | | |
| never in a chapter | the player's pause button, split, merge, release a plan, cancel a recruit | | | | | | |

### 4.10 The Seal lessons (removed, #1075)

Review 6 gave each chapter's result three lessons (`tutorial.<chapter>.lesson1..3`, full sentences). The attention
review (section 1) removed them, with their keys, `lessonsOf` and the list of `hud/ChapterSeal.svelte`: 21 of the 24
restated a card of the same chapter, sometimes word for word, and the rest taught a rule at the exit that the chapter
never showed (the bounce in I, the fort's price and loss in V, clearing a rally point in A2); the Rules page and the
first match's hints carry those. The Seal is the result: the seal, "Chapter N · name", "Complete", chapter IV's VP line
when its clock decided it, and the two buttons. The texts of the 24 lessons are in #1075's PR. If a recap is ever
wanted, its place is the chapter select's detail of a finished chapter (read on demand), not the Seal.

---

## 5. The hints of a match

**[accepted]** 2026-12-29, built in #1092 (the hints and the hover lines). A hint shows at its first case in **any
match** (queue, invite, lobby, bot, the first match); a tutorial chapter shows none. Each shows **once** per account
(kept in the progress, 7.8), never pauses the match, goes away by itself after 12 s or by its close button, and "Turn
off hints" is one click on every hint. One card at a time: of two cases at once the more urgent shows, and the other
waits for its next case; so does a case that comes while a card stands. Without the account's progress (it did not
load) no hint shows. The look is the chapter card (Leader) without the step lozenges, and its place is found by the
rule of the chapter card (section 8.1). The first match is still a normal bot match (`@easy`, `narrows`, unrated, one pause, the full HUD, no locks).

The texts of H1 and H6 to H9 are **accepted by the owner (2026-12-30)** as they stand. A hint whose card has no free
spot waits (section 8.1).

The hints, the most urgent first:

| # | Hint | Trigger (the player's own data) | The card says | Place |
|---|---|---|---|---|
| H6 | No way back | the player gives an order to a group a fight holds (DEC-40), which the client does not send: a click on a place, `X`, a group order | "A group in a **fight** cannot leave it. You can send it help." | the fight |
| H8 | Cut off | the first own `starvation` event (DEC-43, item H) | "**{node}** is cut off from your capital and loses charges, first from its **warehouse**, then from its units." | that node |
| H2 | Over its capacity | the first own node with `attrition_in` set | "**{node}** holds more units than it has room for, so it is losing them one by one. Move some out." | that node |
| H7 | Enemy planned order | the first enemy planned order in the view | "This arrow is an enemy **planned order**. You see its target, but its bonus shots only when the fight starts. An ordinary order shows no arrow." | the arrow; the ring at its target |
| H4 | Strike together | Advanced 1 not done, and an own group joins a fight that already had a round | "Your groups arrived one by one. A **group order** brings them in together (Advanced I)." Key line: "Shift-click to select several" | the arena |
| H3 | Full warehouses / CP at their limit | the first own `charge_burned` or `cp_burned` | Charges: "Your warehouses are full, so new charges are lost. Spend some on buildings or planned orders, or switch to **War**, which makes fewer." CP: "Your CP are at their limit, so new ones are lost. Spend them on orders, or switch to **Economy**, which makes fewer." | the stance chip; the CP gauge for CP |
| H9 | New recruits | the first own `recruited` event | "A new recruit has no **charge** yet and takes one from the **warehouse** of its city." | that city |
| H1 | Map size | 5 s into the match | "The bigger the map, the faster charges and CP come in." | the own capital |

H5 (the rally point) left with the rally point (#1099). The hints read events and view fields the client gets anyway;
they compute no rule (`AGENTS.md` 7.1). No hint quotes a number.

**Hover lines.** One line on the sign itself, in any match; hovering the city shows nothing. A finger's tap on a sign
shows it too, and the click does what it did.

| Sign | Line |
|---|---|
| The warehouse diamonds under a place, where they show | "These diamonds are the **warehouse**: a filled one is a charge, an empty one is room for one." |
| The chevron of the ground, pointing up (the shield on the edge of a city) | "In the **mountains**, the defender gets a bonus shot." |
| The chevron pointing down | "On the **plains**, the defender loses a charge when a fight starts." |
| The warning strip of an enemy planned order (hover or keyboard focus) | the strip's own sentence |

---

## 6. The rules reference

**[accepted] 2026-12-29, as built by #1096.** "Rules", opened from Charter and never inside a match, is one sheet of
**5 sections**, 200 to 250 words in all (titles not counted, numbers counted). It keeps what the map does not show:

| Section | Holds |
|---|---|
| Supply | charges move by themselves, one road at a time; who is served first (groups short of charges, unpaid buildings, gathering plans), then the front; a charge on a lost road; a full factory; cut-off factories stop and areas without one lose charges |
| Order of a fight | each charge is one shot; the shots of a round, bonus shots first; opposing shots cancel out; an unopposed shot kills, uncharged units first |
| Terrain and forts | mountains, plains (DEC-45: the charge is lost as the fight starts) and forest for a defender with a charge; the road fort's toll; a capture destroys it |
| Numbers | CP and factory rates in Balance on a middle-sized map and that bigger maps are faster (map tempo scales them per map, so no fixed number is claimed for the match); the CP cap; the round; the pace of a plan's bonus; the VP period; winning and the match length |
| Rare cases | a defender that just left a place is caught in the fight there; "On the land of your own capital you always see that an enemy is there, even with no group nearby." (DEC-51, #1103; DEC-51 shows the capital's half of a road only) |

Every number comes from `ruleset_public` of the main ruleset (`GET /api/ruleset`, section 7.6), never from a string.
None of the eight open rules of #1092 goes into it, and it gets no `Esc` line (`?` lists it in a match). What the
reference no longer says is told by the chapters, hints and hover lines, or by the screen itself (#1096, the table of
removed rules); no retreat, rally point or capacity ring is mentioned.

---

## 7. The technical plan

### 7.1 A chapter from a prepared state: the map format suffices

**Checked** in `docs/design/map-format.md` and the code (`gow_sim.maps._parse_node`, `gow_sim.state.initial_state`):

| Needed | The map format today | Used by the chapters |
|---|---|---|
| Owners | yes: `start_owner` per node, any node (one capital per player, owned by it) | yes |
| Starting garrisons | yes, one group per node, `start_units`, `start_charged` (an empty or half-charged group too: II starts Westmarch 3/0); **not** in provinces, **not** in neutral nodes (load errors) | yes, only in cities and capitals |
| Warehouses | **capital only**: `start_stock` of any other node is dropped (DEC-41 item 9); a capital may start at 0 (validated) | the capital's stock; I starts it empty; the roads fill the rest in seconds; III relies on the empty city warehouses |
| Buildings | **no**: every capital has its barracks and its factory (`initial_state`), nothing else can be set | Advanced 2 uses the capital's barracks; III builds its own |
| CP, stance | no (the ruleset: `cp.start`, `economy.start_stance`) | `cp_start` of the chapter file (7.3): chapter I; `cp_ticks_start` (the CP progress at the start): chapter II |
| Groups on roads, gathering plans, fights in progress | no | none needed (the scripted opponent makes them) |

**Finding: the eight chapters need no map-format extension.** Each was designed inside these limits and played on
the simulation (section 4). The chapter maps are ordinary map files with `meta.symmetry = "none"`.

If a later chapter ever needs more (a prebuilt factory, a stocked city), the smallest extension stays the one of round
1: optional `start_factory`, `start_barracks` and a kept `start_stock` for maps with `meta.start = "as_written"` (a DEC
note bending DEC-41 item 9 for such maps, `gow_sim.maps`, `initial_state`, `MapFile`, `PROTOCOL_VERSION`++, the
validator; no `SIM_VERSION`). Not needed now.

### 7.2 The chapter maps

- `maps/tutorial/<id>.json` (`tut-move`, `tut-supply`, `tut-build`, `tut-attack`, `tut-defence`, `tut-group`,
  `tut-flow`), outside the pool like `maps/menu/` and `maps/gen/`: never served to the queue, a lobby or a
  tournament.
- **Validation:** they fail the design checks by design (`fairness` of `meta.symmetry = "none"`, `neutral_space`).
  `gow-maps validate` gets `--checks <list>` and the profile `--checks tutorial`; `maps:validate` (and `check:py`) runs
  the tutorial glob with the structural checks only (`format`, `names`, `connectivity`, `planarity`, `travel_ticks`,
  `degree`, plus `symmetry`, which for a map without a mirror only checks the identity table the tie-breaks rely on); the
  `warehouse` check against `mvp-7` runs as for every map.
- `maps:bake` and `maps:preview` take the glob too (backgrounds as for any map; no geography file, so no water). The
  walkthrough frames were drawn on such bakes (section 8).
- `gow_server.maps.MapCatalog` loads them as a separate group, served by `GET /api/maps/{id}` (the client draws a
  match map from the server), never in `GET /api/maps`, a random pick or a `map_id` of another match (422).

### 7.3 The chapter definition: one data file per chapter

`tutorial/chapters/<id>.json`, validated by a Pydantic model in `gow_protocol.tutorial` (the only source of truth,
`AGENTS.md` 6), exported to the JSON schema and to TypeScript by `regen` like `MapFile` (the type `Chapter`; unlike a
message, a field with a default may be left out of a file, so it is optional in TypeScript). The server reads it, the
client imports it at build time (as `app/menuMap.ts` imports the menu map). Chapter ids: `units`, `economy`,
`building`, `attack`, `defence` (main road), `group-orders`, `supply-distribution` (Advanced). Chapter I
as it is in the code:

```json
{
  "id": "units",
  "road": "main",
  "number": 1,
  "map": "tut-move",
  "cp_start": "cap",
  "ui": [],
  "opponent": [],
  "beats": [
    {"id": "1", "on": {"start": true}, "pause": "action",
     "allow": [{"move": {"from": "Highhold", "to": "Ashford", "planned": false}}],
     "mark": [{"group": "Highhold"}],
     "subject": [{"node": "Highhold"}, {"order": ["Highhold", "Ashford"]}, {"node": "Ashford"}]},
    {"id": "2", "on": {"ui": "select", "group": "Highhold"},
     "mark": [{"node": "Ashford"}, {"order": ["Highhold", "Ashford"]}],
     "subject": [{"node": "Highhold"}]},
    {"id": "3", "on": {"event": "node_captured", "node": "Ashford", "by": "you", "after": 12}, "pause": "continue",
     "allow": [],
     "subject": [{"group": "Ashford"}, {"node": "Ashford"}]},
    {"id": "4", "on": {"continued": "3"}, "pause": "action",
     "allow": [{"move": {"from": "Ashford", "to": "Elmstead", "planned": false}, "max": 2}, {"cancel_order": {}, "max": 1}],
     "mark": [{"group": "Ashford", "click": 1}, {"node": "Elmstead", "click": 2}, {"order": ["Ashford", "Elmstead"], "click": 2}]},
    {"id": "5", "on": {"event": "node_captured", "node": "Elmstead", "by": "you", "after": 12}, "pause": "continue",
     "allow": [],
     "mark": [{"node": "Ashford"}, {"node": "Kestrel"}, {"node": "Brackenfold"}],
     "subject": [{"node": "Elmstead"}]},
    {"id": "6", "on": {"continued": "5"}, "pause": "continue", "allow": [],
     "mark": [{"node": "Kestrel"}, {"node": "Brackenfold"}],
     "subject": [{"node": "Elmstead"}]},
    {"id": "7", "on": {"continued": "6"}, "pause": "action", "ui": ["terrainMode"],
     "allow": [{"move": {"from": "Elmstead", "to": "Fordham", "planned": false}}],
     "areas": [{"word": "plains", "nodes": ["Ashford", "Fordham", "Kestrel"]},
               {"word": "forest", "nodes": ["Elmstead", "Reedwick", "Thornby"]},
               {"word": "mountains", "nodes": ["Highhold", "Brackenfold", "Stormcrown"]}],
     "mark": [{"group": "Elmstead", "click": 1}, {"node": "Fordham", "click": 2},
              {"order": ["Elmstead", "Ashford"], "click": 2}, {"order": ["Ashford", "Fordham"], "click": 2}]},
    {"id": "8", "on": {"event": "node_captured", "node": "Fordham", "by": "you", "after": 12}, "pause": "continue",
     "allow": [],
     "mark": [{"node": "Kestrel"}],
     "subject": [{"node": "Fordham"}]}
  ],
  "fails": [],
  "goal": {"all": [{"view": {"own": "Ashford"}}, {"view": {"own": "Elmstead"}}, {"view": {"own": "Fordham"}}]}
}
```

- **`cp_start`** (optional): the starting CP of the chapter, `"cap"` or hundredths in `0..cp.cap`. The server plays the
  chapter on the main ruleset with only `cp.start` replaced (a derived `Ruleset`, `dataclasses.replace`, as map tempo
  derives `Match.rules`); no rule number in code, no new rule.
- **`cp_ticks_start`** (optional, review 5): the player's progress toward the next CP income at the start
  (`PlayerState.cp_ticks`), below the CP period of the start stance (`TutorialDirector.prepare` checks it on the
  match's rules, map tempo applied, and sets it before the first tick): II starts at 70 of 100, so its first income
  comes 3 s after its first card. A starting state like a garrison, not a rule.
- **`always`** (optional, review 5): commands allowed at every beat besides the beat's `allow` (IV, V and the
  Advanced chapters: `[{"set_stance": {}}]`); one never ends a card's pause and has no `max`.
- **`ui`**: the pieces shown at the chapter start (section 4.9's flags; `check_chapters` checks it equals what the chapters
  before it leave: a main chapter those of the main chapters before it, an Advanced one those of the whole main road, so
  a chapter played alone still starts right; the clock never carries over); a beat's `ui` adds pieces, its `hide`
  removes them.
- **`allow`**: per beat, a list of command patterns: the command type of the wire (`move`, `cancel_order`,
  `build_factory`, `build_barracks`, `recruit`, `set_stance`, `fortify_road`, `group_move`, `set_rally_point`) and its
  places by name (`from` the group's node, `to`, `node`, `toward` the road's other end, `groups` by their nodes,
  `stance`, `planned`: `true`, `false` or absent for either; an absent field matches any); `max` bounds how often the
  pattern is accepted while the beat lasts. Every `move` of chapters I to V is `"planned": false` except IV.7 (planned)
  and IV.11 (either). `forfeit` (leaving) is always allowed. A beat without `allow` keeps the one before it
  with its counts (a UI beat must not have one; A2.3 keeps A2.2's); `[]` allows nothing. Split, merge, releasing a plan,
  cancelling a recruit and the leaf shift have no pattern: never allowed in a chapter.
- **`pause`**: `"continue"`, `"action"` or absent (section 4.0). A UI beat must not pause (the server does not see it).
- **`until`**, **`lasts`** (#1092): the own end of a text beside the running game: a trigger (an event, an accepted order,
  a view fact; no `after`), a number of ticks, or the first of both. The text goes, the beat stays the current one with its
  locks and its HUD until the next begins (`TutorialMsg.ended`).
- **`still`** (client only, with `pause = "continue"`): the picture runs on so many ticks past the stop and then holds, so
  the shot the card speaks of is in view (the stops inside a fight: IV.3, IV.4, IV.9, V.2). Absent: whatever is under way
  is played to its end.
- **`areas`** (optional, client only): the terrains the card speaks of, each with the word of the card and its places
  (I.7), outlined and named all at once. **`subject`** (optional, client only): what the card is about without a mark on
  it, written like the marks; the card never covers it (section 8.1), and the leader points at the first one when the card
  has no mark. **`with_goal`** (client only): the beat fires with the goal (A1.5): the client keeps
  its card as a stop before the Seal. **`optional`**: the beat after it may begin first, and this one is then passed
  over (IV.8).
- **`clock`** (review 5; IV.10): the chapter's clock starts with this beat and runs out that many ticks after the beat
  began; the chapter is then done, won by VP, unless its goal came first. At most one beat of a chapter has one.
- **`focus`** (review 4, P5): a focus beat, `<n>W` after beat `n`: no card, no text, no step lozenge, no pause, no
  `allow` of its own; for that many ticks its marks light the places, roads and warehouse rows where charges are made
  and carried over a dimmed map (a `hud` mark outlines the HUD piece). The beat after it begins when its trigger has
  fired and the focus is over. **`acts`** (client only, default 1): the orders of the beat's `allow` the card asks for;
  once that many stand (a cancel takes one back) the card goes.
- **`mark`**: the marks of the beat, each with an optional `click` (1 to 3, #1092: in an order of several clicks the mark is
  lit while that click is the next one; absent: all the time) and one of: `{"node": X}` (with `"ring": true` the wide ring of capacity
  and fights), `{"group": X}` (the own group standing in X), `{"road": [A, B]}`, `{"hud": "cp" | "stance" | "vp" |
  "clock" | "alerts" | "factories"}`, `{"menu": "factory" | "barracks" | "recruit" | "fortify" | "rally", "at": X}` (the
  item of X's menu), `{"stance": S}` (the item of the stance menu), `{"vp_badge": X}`, `{"order": [A, B]}` (the road from A to
  B, ruled, with an arrow: the way of the order asked for, or the road to click), `{"bonus": X}` (the bonus number over the
  target of a planned order), `{"fight": X}` (the line-up of the fight at X), `{"recruit": X}` (the units being recruited there), `{"enemy": X}` (review 5: the enemy figure seen on a road that touches X, the fact of
`enemy_road`, followed as it walks: II.5); and since review 4 (P3) the element of a place, lit itself:
  `{"capacity": X}` (the figure of its room), `{"warehouse": X}` (its warehouse row), `{"warning": X}` (the amber sign in that row), `{"count": X}` (the
  number or range under the group there).
- **`on`** (triggers), exactly one kind: `start`; `event` with its filters (`node`, `to` the `to_node`, `edge` by its two
  ends, `by` and `winner` as `you` or `enemy`, `where` exact fields, `min` integer fields at least, `group_of` "the
  event's group was named by an earlier own event of this kind"); `accepted` (an own command the server accepted, a
  pattern as in `allow`, its places as they were when it was sent); `view`, one fact of the own view: `own` (the node is
  yours), `starving` (`starve_in` set), `warehouse_full` (A3.4), `group_full` (an own group stands in the own node, every
  unit charged), `enemy_road` (an enemy group seen on a road touching the node: the view says where a figure is, never
  where it goes), `enemy_plan` (an enemy planned intent targets the node), `left` (no own group
  stands in the node: a planned order has set off, #1092); `continued` (Continue on that beat); `any` (the first of several that fires: A3.3's `packet_lost` or Lowfield taken by the enemy); `ui` (client only: `select` of a group, `group` the node it stands in or absent for
  any). **`after`** (review 4, P1) on any trigger the server fires (not `start`, `ui`, an inner trigger of `any` or a
  goal condition): the beat begins that many ticks after its trigger fired.
- **`goal`**: `{"all": [...]}`, every condition at once; an `event` condition holds once its event came (`since` a beat,
  `count` times), a `view` condition while it is
  true.
- The texts are not in the file: the key of a beat is `tutorial.<chapter>.<beat>` in the client dictionaries. Node
  names, not ids: the file reads the way the chapter is written, and `check_chapter` checks every name and road against
  the map.

### 7.4 The scripted opponent

`gow_bots.bots.scripted.ScriptedBot`, a `Controller` built from the chapter's `opponent` list. It imports only what a
bot may (`gow_sim.view`, `gow_sim.commands`, `gow_sim.maps`; `AGENTS.md` 2): it reads the `PlayerView`, finds "the own
group standing in node X" there and answers `Move` (ordinary or planned with its bonus) with opaque ids. A step fires
at a tick (`at`) or on a fact of its own view (`when`: `owns` a node, as chapters II and V need; Advanced 2's raid is
an `at` step); each fires once; a
step whose group is gone is skipped (the text never depends on it). Deterministic like every bot (no seed is needed).
**PR 1:** the server calls the scripted seat every tick (`BotSeat.decide_every = 1`; the bot is a `Glancer`, so a call
between its steps builds no view), not every 5 ticks as the plan said: `at: 200` is the move applied at tick 200 and a
`when` step answers in 1 tick, so every chapter plays at the ticks of section 4 exactly (the plan's 5-tick cadence would
have moved the opponent's ticks by up to 4). A paused chapter does not step, so the opponent waits with it.

### 7.5 The beat director: the server walks the beats, the client draws them

The locks and the pauses need the current beat on the server, so the **server walks the beats** and the client draws
the beat the server names (round 2 had the client walk them and the server check only the goal; two walkers could
disagree).

- **`TutorialDirector`** (`gow_server.tutorial`, plain Python, no I/O): built from the chapter file and the map. After
  every step of a chapter match it reads what player 0 receives anyway: the events of `events_msgs(events, 0, key)`
  (fog applied), the results of player 0's commands, and `match.view(0)`; it matches the next beats' triggers
  (comparing fields with the file, never working out a rule, `AGENTS.md` 7.1), keeps the current beat, its `allow`
  with the `max` counters, its pause, and checks the fails and the goal.
- **The walk** (PR 1): after a step, the beats after the current one are tried in file order and the first whose
  trigger fires begins; a UI beat is passed over, an `optional` one may be passed over by the beat after it, any other
  stops the search (so a later beat never fires out of order). A beat that does not pause lets the next one fire in the
  same tick; a Continue tries the next beats again on the facts of the same tick. A failure beat fires once, from any
  beat; the main beats go on after it.
- **Waits** (review 4, #1047). A beat whose trigger fired before its time (`after`, a focus beat not over, a beat armed
  before it) is armed with the tick it begins; the beats after it go on being tried in order and are armed in turn,
  so each begins when its time has come and the beat before it has been continued. An armed beat and a stop that is up
  hold the goal back, so their cards show before the result (A1.5; I.8, #1092). A failure beat with `after` begins that many ticks after its trigger. An `action` card's pause ends
  when the server admits a command of its `allow` (in `submit`); if the simulation then rejects it, the card waits
  again.
- **The client** gets the beat in a new server message `tutorial` (`{chapter, beat, ended, paused, used, done, tick,
  clock_end, by_clock}`: `clock_end` (review 5) is the tick the chapter's clock runs out, `by_clock` that it ran out; `beat`
  is `null` before the first one, `ended` (#1092) that the text of the beat had its own end, `used` counts the accepted commands of each `allow` entry against its
  `max`, `done` says the goal holds, `tick` (review 4) is the tick the beat began; sent on every change, after the
  tick's acks and events, and after `welcome`); it shows that beat's card, mark, `ui` and `allow`, the card once its
  map has drawn `tick`. Only the UI beats (a selection) are walked by the client itself, between two
  server beats; they change neither the pause nor the locks.
- **The goal**: when it holds, the server queues a `Forfeit` of the scripted side, a normal command, so the match ends
  with `match_end` (the player wins, `reason = forfeit`). Chapter IV ends by itself (`reason = capital`). The client
  knows it is in a chapter (it started it) and shows the Seal instead of the match result. Alternative: a new
  `EndReason.TUTORIAL` (a cleaner record, `PROTOCOL_VERSION`++); not needed.

### 7.6 Server

- **`POST /api/tutorial-matches {chapter}`** (`gow_server.tutorialmatch`; the director in `gow_server.tutorial`; the answer
  `{match_id, map_id, chapter, player}`, `player` always 0): loads the chapter file, its map from
  `maps/tutorial/`, the main ruleset (with `cp_start` applied); seat 0 the player, seat 1 the `ScriptedBot`; unrated,
  not a bot level of `botmatch` (no `@level`). It goes through `MatchLifecycle` like a bot match: `claim` (one active
  match per player), the caps (`GOW_MAX_BOT_MATCHES`: a scripted match is cheap but still a match), the connect
  timeout (also while the first card waits). No replay file is kept (a chapter is scripted; the headless tests are its
  record). The runner gets the director (`MatchRunner(..., tutorial=director)`). The chapters are loaded and checked at
  start-up (`ChapterBook`): a broken one stops the server; a server without `maps/tutorial/` (a test's map folder) has the
  tutorial off (503). `GET /api/me/active-match` says `chapter` for a running chapter, so a reload can return to it as a
  chapter.
- **The page first.** A chapter steps no tick until its player's page has the map on screen: the client sends `shown`
  once the first snapshot is drawn, the baked background is in (or failed) and two more frames have passed, and says it
  again on every new connection (the server ignores it then). So a page that freezes while loading misses no card
  (chapter V, whose first card does not stop, ran on without the player). The hold cannot last for ever: a page that
  never says it has `SHOW_TIMEOUT_S` (60 s) from its first connection, then the chapter runs without it; a chapter
  nobody joins is dropped by the connect timeout, a page that goes away loses by the reconnect window (DEC-05), and
  leaving ends the chapter at once. A reload in the middle of a chapter changes nothing.
- **Locks.** `MatchRunner.submit` hands every command of player 0 to the director (PR 1: in `submit` rather than in
  `step`, so a refusal is answered while a card waits): a command the current beat does not allow never reaches the
  simulation and is answered at once with an `ack` whose `reject_code` is `INVALID_ARGUMENT` and `applied_tick` the next
  tick (an existing code, no protocol change; the client never sends it, it only stops a modified client). The scripted
  side is not locked. Commands are matched on the resolved internal command and the state (a group's node), on the
  server only. A `forfeit` (leaving) is always admitted and ends a card's pause.
- **Pause.** When the director enters a beat with `pause`, the runner calls its existing `pause()` (the loop already
  waits on `_resumed`) and sends `tutorial {paused: true}`; it is not the private-match pause: no `request_pause`, no
  `_pauses_used`, no `pause_max_s` timer, no `paused` message. It ends with `resume()`:
  - `continue`: on the existing client message `resume` from player 0 (`request_resume` of a tutorial runner asks the
    director; a `resume` during an `action` pause is refused with the existing `PAUSE_DENIED`);
  - `action`: in `submit`, when a command of player 0 matches the beat's `allow` (it applies at the next tick).
  The player's own `pause` is refused in a chapter (`pause_available` false, no pause button). The reconnect window
  (DEC-05) still runs while a chapter waits: a player who leaves the tab loses the chapter, as they would a match, and
  replays it.
- **The match row:** a new column `matches.kind` (`match` | `tutorial`, an Alembic migration, default `match`), so the
  profile, the stats and the result counters skip chapters. The first match is an ordinary bot match
  (`POST /api/bot-matches {level: "easy", map_id: "narrows"}`), kept and listed like any.
- `GET /api/ruleset`: `RulesetPublic.from_ruleset` of the main ruleset (unscaled; the reference says bigger maps are
  faster). Public, cacheable. `api.gen.ts` by `regen:api`.

### 7.7 Client

- **Screens** (Svelte, `app/tutorial/`): the entry popup (`TutorialOffer.svelte` on `theme/StoneOverlay.svelte` with
  `LapisButton`, as `app/LogoutDialog.svelte`; the checkbox a native `input type="checkbox"` drawn as an engraved box),
  shown by the main screen (`app/PlayScreen.svelte`) on the conditions of section 3; the result (Seal) and the chapter
  select (Charter), section 7.20; the stone and the rule frame of ui-style 69.
- **In a chapter:** the match screen as it is, without the start banner (`hud/StartBanner.svelte`: beat 1 replaces
  it), plus a `TutorialCoach` (HTML over the map): the Leader card, on a `continue` beat with the line "Click anywhere to
  continue" (#1092; no "Paused" plate since review 5). The Compass mark of a place on the map is drawn by PixiJS in the effects layer (a baked
  sprite, `render/bake.ts`, one texture; the compass points turn once), the card and its leader are HTML (`AGENTS.md`
  7.2). A mark on the HUD (the CP gauge, the VP rail, the stance chip) is an HTML outline. The exit dialog reads "Leave
  the chapter". The click of a stop sends `resume`.
- **Gating** (`tutorial/gate.ts`, plain TypeScript): the set of `ui` flags of the current beat (the chapter's start
  set, plus the beats' `ui`, minus their `hide`). The HUD reads it from the coach state (`$state.raw`, replaced on a
  beat change only): `TopBar` hides the CP gauge, the factory counter, the stance chip, the VP rail and the clock by
  flag; `EdgeSigns`, `AlertStack` and `ToastStack` by `alerts` and `notices`; tips drop the lines of hidden flags. The
  map reads it once per beat as a `RenderGate` passed to the views (plain TS, `AGENTS.md` 7.2): `cityView` skips the
  warehouse row, the VP badge and the building marks, the packets view the packets, `alertView` the pocket and
  starvation marks, `entityView` the terrain badges. Outside a chapter the gate is "everything", so a match changes in
  nothing.
- **Locks:** `OrderController` gets an `allow(command): boolean` from the coach (the beat's patterns matched on the
  ids and nodes the client already has); a menu item, a key or a target click whose command is not allowed is
  disabled. The locked look (dimmed, icon only, a lock glyph, no hover) is one style of `Radial.svelte` and the top-bar
  chip; the locked item's `aria-disabled` and its tooltip "Not yet" tell a screen reader. A click on a target that is
  not allowed pulses the card's action line.
- **All strings** through `t()`, keys `tutorial.*`; every rule number of the reference from `ruleset_public` (formatted
  by the existing `hud/format.ts`), every key from the player's bindings (`keyLabel`).
- **Hints of the first match:** `hud/HintCard.svelte` fed by the event stream and the view (section 5), on only in the
  match the tutorial started (a flag of the session); the gate is "everything" there.
- Reduced motion: the compass points do not turn and the glow does not breathe; the card appears without the burin
  stroke; a seal on Charter is pressed without the stamp.

### 7.8 Progress

The progress belongs to the account, a guest included, not to the browser (owner decision 2026-11-14, #1049: after
`stack:reset` wiped the database the progress was still there, because it lived in `localStorage`; now a fresh database
is a fresh tutorial and a player keeps the progress across browsers).

- **Storage.** `players.tutorial`, one nullable JSON column (Alembic `0010`), the document of
  `gow_server.tutorialprogress.TutorialProgress`: `{"done": ["units", "economy"], "offer_off": false, "first_match":
  false, "first_match_id": null, "hints": ["H1"], "hints_off": false}` (`first_match_id`: the first match while it runs,
  PR 3, 7.12). `NULL` is the empty progress. One column and not a table: the document is read and written whole, only
  by its owner, and has no query of its own. A chapter or hint id that no longer exists (`rally-points`, `H5`, #1099)
  is left out when the document is read, the rest is kept.
- **Who writes what.** The chapters done: only the server. When a chapter match ends and its director reached the goal
  (`done`), `MatchLifecycle` records the chapter on the account (`mark_done`, in the thread that saves the result), so
  a client cannot claim one. The flags of the interface (`offer_off`, `first_match`, `first_match_id`, `hints`,
  `hints_off`): the client, with `PUT /api/me/tutorial`, which replaces them as a whole (`extra="forbid"`, strict
  booleans, known hint ids, at most 5, a match id of digits only). `GET /api/me/tutorial` answers the whole progress.
  `offer_off` is set by either button of the entry popup with "Don't show again" ticked.
- **The client** reads and writes only the server (`tutorial/progressState.svelte.ts`): it loads the progress when the
  main screen is reached (a start, a login, a new guest), shows a change at once and sends the flags in the background,
  in order; a chapter that reached its goal is shown at once without being sent. A server that cannot be reached leaves
  the empty progress for the visit. Whether the popup was shown in this visit is kept in memory only, so it shows at most
  once per entry.
- **No import of the old browser key.** Older versions kept the progress in `localStorage` (`sbf.tutorial`); it is not
  read any more (owner decision 2026-11-14: it brought old progress back into a fresh database, and nobody but the owner
  had any). A stale key stays in the browser, unused and harmless. The chapters are marked only by the server.
- **A guest and an account** have separate progress when they are separate players. A guest that sets a password stays
  the same player and keeps its progress; logging in to another account loads that account's progress.

### 7.9 Versions, DEC, protocol

| Change | Needs |
|---|---|
| Rules | none: no DEC, no `SIM_VERSION`, no golden replays (`cp_start` replaces a ruleset value for a chapter, like map tempo) |
| The server message `tutorial` (`chapter`, `beat`, `paused`, `used`, `done`) | `PROTOCOL_VERSION`++ (53 to 54), `regen:protocol`, in PR 1 |
| Its `tick` (review 4, #1047) | `PROTOCOL_VERSION`++ (54 to 55), `regen:protocol` |
| Its `clock_end` and `by_clock` (review 5, #1054) | `PROTOCOL_VERSION`++ (55 to 56), `regen:protocol` |
| The client message `shown` (a chapter waits for its page) | `PROTOCOL_VERSION`++ (60 to 61), `regen:protocol` |
| A locked command | none: an `ack` with the existing `INVALID_ARGUMENT` (Q10) |
| Pause and resume of a chapter | none on the wire beyond `tutorial`: the existing `resume` message; the runner's existing `pause()` and `resume()`. A line in DEC-05 (mechanics.md 19: "a tutorial chapter pauses at its cards, no limit") in PR 1, no new DEC: pauses are server settings, not rules |
| Chapter files (new Pydantic model) | the schema and `protocol.gen.ts` by `regen` (no WebSocket message carries them) |
| `POST /api/tutorial-matches`, `GET /api/ruleset`, `GET /api/me/active-match` with `chapter` | `api.gen.ts` by `regen:api` |
| `matches.kind` | an Alembic migration |
| Validator `--checks`, the tutorial glob of the map tasks | `mise.toml` and `AGENTS.md` section 3 in the same PR |
| The removal of How to play v1 | `regen:howto` gone from `mise.toml` and `AGENTS.md` |

`ruleset_public` already has every number the rules reference quotes (section 6); no card quotes one (round 4), so
`starvation` is not added (round 3 added it for the text of beat II.4). The capital's VP multiplier (DEC-03) is
not quoted (beat IV.8 points at the VP rail, whose `vp_gain` already includes it), so it is not added.

### 7.10 Implementation in three PRs

| PR | Contents | Estimate |
|---|---|---|
| 1. Server, bots, data | the eight maps and chapter files (with `ui`, `allow`, `pause`, `cp_start`); `gow_protocol.tutorial`; the `tutorial` message (`PROTOCOL_VERSION`++); `ScriptedBot` with `at` and `when` steps; `TutorialDirector` (triggers, locks with `max`, pauses, fails, goal) and its hooks in `MatchRunner` (`step`, `submit`, `request_resume`); `POST /api/tutorial-matches` with the closing `Forfeit`; `GET /api/ruleset`; `matches.kind`; the validator profile and the map tasks; the DEC-05 line. Tests: the director on every chapter file (each beat's trigger, its `allow` accepted and everything else refused with `INVALID_ARGUMENT` and no state change, `max`, `pause` stopping the ticks and `continue`/`action` resuming them), the runner with a controllable clock (no tick passes while paused), every chapter played headless by its opponent script and a scripted student to its goal at the ticks of section 4 ("Verified", the expected values from this document, `AGENTS.md` 0.4), IV.F's branch | L, 4 days |
| 2. Client: chapters | the entry popup with "Don't show again", the Sheet, Charter with the Advanced seals (after V) and the "First match" button, the Seal, the slides of IV.2, the marks in turn of I.7, the coach (Leader card, Continue, Paused plate, Compass sprite, HUD outlines), the gate in the top bar, the alerts, the tips and the map views, the locks in `OrderController` and the locked look of the radial and the chip, the exit wording, no start banner in a chapter, progress; Vitest of the gate (each flag hides its pieces, "everything" changes nothing), of the allow matcher and of the coach on recorded `tutorial` streams; `shots` of the new screens and of gated chapter scenes; the `visual` references | L, 5 days |
| 3. Client: first match and reference | the five hints of section 5 with their triggers; the rules reference on `GET /api/ruleset`; the removal of How to play v1 and `regen:howto` | M, 2 days |

### 7.11 PR 2 as built (the client's chapters)

What the client PR built, and where it differs from 7.7 or from the walkthrough (each with its reason):

- **Data.** `src/tutorial/chapters.ts` bundles `tutorial/chapters/*.json` and the chapter maps of `maps/tutorial/`
  (`*.json`, `*.bg.webp`) at build time; the caddy image copies them (`deploy/caddy.Dockerfile`). A Vitest
  (`src/tutorial/tutorial.test.ts`) checks that every beat of every chapter file (its slides, its failure beat) has its
  text in the dictionary, that every `tutorial.<chapter>.*` key is a beat's text, its action line or the chapter's own
  words (name, line, goals, lessons, length), and that every mark names a place of the map.
- **Card texts** are dictionary strings with a little markup cut into segments (`tutorial/rich.ts`): `**word**` bold,
  `{click}` the mouse glyph, `{warn_sign}` the amber sign, `{shift}` and `{<action>_key}` a key cap with the player's
  binding. No `{@html}`.
- **Coach** (`tutorial/coach.svelte.ts`): reads the `tutorial` messages, walks the UI beats on a selection, pages the
  slides, keeps the A1.5 card with Continue before the Seal; `current` is replaced on a change only. Continue sends
  `resume`. The connection treats a chapter's pause like a private pause (no snapshots while it waits, so the watchdog
  of a silent link does not reconnect).
- **Gate.** The HUD reads the gate as a prop (`TopBar`, `Hud`: the warnings at the top, the notices, no start banner).
  The map reads it through its source: the chapter's `TutorialSource` filters the frame the map draws
  (`render/renderGate.ts`: the warehouse row and the amber sign, the packets and the pocket and starvation marks, the
  building marks, the recruit queue, the rally point, the terrain chevrons, the road forts and their toll) and the scene
  switches the VP badges of the map file. A filter of the frame, rather than a flag in each view, keeps the views as
  they are; a normal match has no gate and the frame goes through as the same object. The dev screen shows a frozen
  scene through a gate (`/?scene=<id>&gate=cp,notices`, `mise run shots`: `gate-chapter-<n>.png`).
- **Marks.** The Compass of a place, a group, a VP badge, a road and the marks in turn are drawn by PixiJS
  (`render/coachMarkView.ts`, baked sprites of `render/compassShapes.ts`); the HUD outlines and the ring of a menu item
  are HTML/SVG over the HUD. A group's mark has the size of its place's mark (the walkthrough rings the place). A
  menu mark (`{"menu": ..., "at": X}`) rings the place X until its menu is open, then the item: the menu is closed
  when the card shows, and the player has to find X first. The coach stands over the radial menus (it points into
  them) and hides while a dialog of the HUD is open.
- **Card placement** (`tutorial/leader.ts`) is the walkthrough's: a 10 px grid scored by overlap with every place and
  its name, the marks, the top bar and the open menus (and, since review 5, the arenas of fights at any cost), then by
  the distance to the target; it is done
  again when the card, its slide or its size changes, or its target moves (the camera). The leader keeps off the signs
  and names of all places, the marked one included (`MapAnchors.signs`): a spot whose leader would run through one
  costs more than covering a name, and a standing card whose leader comes to cross one is placed again.
- **Locks.** `OrderController` takes `locks` (the coach): a command the beat does not allow is not sent, a click on a
  target it does not allow keeps the selection and pulses the card's action line, the keys of hidden pieces do nothing,
  split, merge and release are never in a chapter. A locked menu item has the radial's disabled look, its icon only
  and a padlock; the stance chip is at 40 % with a padlock; both say "Not yet".
- **Screens.** "?" on the screens before a match now opens the chapter select (the help of #919 is the tutorial);
  "Rules" on Charter opened the How to play page as it was until PR 3 replaced it (7.12). The Sheet's map is the chapter map
  drawn as an SVG over its baked ground (as the map cards of the menus), not a frame of the client: a frame needs a
  running chapter. The first match is the bot match of section 5 started from Charter; its end sets `firstMatch`.
- **Privacy.** The progress is listed in the privacy text with the guest account data on the server (no longer with the browser entries, 7.8).
- **E2E.** The players of the existing e2e tests turn the popup off before the page loads (`Player.create`); the new
  `e2e/tests/tutorial.spec.ts` plays the popup, the intro, chapter I to its Seal with a reload in the middle, Charter
  in progress, the slides of IV.2 and leaving a chapter (on `test-short`, the e2e ruleset: a chapter counts ticks, and
  chapter I ends at tick 229 of its 600).

### 7.12 PR 3 as built (the first match's hints, the rules reference)

What the third PR built, and where it differs from sections 5, 6, 7.7 or the walkthrough (each with its reason):

- **The first match across a reload.** The progress keeps `firstMatchId`, the match the chapter select started as the
  first match, while it runs (7.8 gains the field). A reload returns to the match (`GET /api/me/active-match`) and the
  client still knows it for the first match: its hints go on, and its end (any end, a forfeit included, as in PR 2)
  sets `firstMatch` and clears the id. PR 2 kept the id in memory only, so a reload lost both.
- **Code.** The triggers are plain TypeScript (`tutorial/hints.ts`, `HintWatcher`: snapshots and own events in,
  the hints ready out; no rule is worked out), the state is `tutorial/hintCoach.svelte.ts` (one hint at a time, the
  12 s timer, "Turn off hints", the progress), the card is `hud/HintCard.svelte` (7.7 named it `hud/HintCoach.svelte`)
  and the Compass of its place is the map's (`tutorial/hintSource.ts` gives `render/coachMarkView.ts` the marks, as a
  chapter's source does). LiveMatch builds the coach only for the first match (`hints` from the progress).
- **One hint at a time.** A trigger that fires while a hint is up waits; the next shows after the close and a gap of
  1.5 s (`HINT_GAP_MS`), so two cards never read as one. H2 is read from the latest view, so a place that is no longer
  over its capacity when its turn comes is not named. H3 is one hint: the first burn (charges or CP) decides its
  version. A hint counts as shown when it appears, not when it closes. Its 12 s stand still while the pointer or the
  focus is on the card (WCAG 2.2.1: a player reading it is not cut off) and run on when they leave.
- **H1** fires on the first snapshot at or after 5 s of match ticks (`5 * tick_hz`), so a reload past 5 s still shows
  it once. **H4** compares the own groups of a fight between two snapshots (a fight first seen after a reload does not
  fire).
- **Placement.** The card stands within 260 px of its target, on the spot there that covers least: every place and
  its name count (the walkthrough counted only the places within 170 px of the target, which on the client's denser
  camera put cards over names), and the arena of the fight H4 points at, the HUD, the open menus, the notices with
  room for one more (a notice that comes in moves the card) and the legal footer are kept clear. On a crowded map the
  card may still lie over a place other than its own. A hint on the
  HUD (H3) outlines the stance chip or the CP gauge like a chapter's HUD mark.
- **The rules reference** is `app/tutorial/RulesScreen.svelte` (the sections and their numbers in
  `tutorial/rules.ts`), a sheet of the pages' frame (`board/SheetFrame.svelte`: the top bar, "?" marked, which goes
  back to the chapters like "Back to chapters" and Esc). Its five sections are those of section 6 (#1096; they
  replaced the thirteen of the first build). The numbers are formatted by the locale (`0.5`, `5 s`, `15 minutes`); a
  failed request says so and offers "Try again".
- **Removed** (section 6): `app/HowToScreen.svelte`, `apps/client/src/howto/`, the `howto.*` strings (the copyright
  line moved to the settings' About), `scripts/export_howto.py`, `tests/test_export_howto.py`, the task
  `regen:howto` (`regen` runs `regen:protocol` and `regen:api`) and its row in `AGENTS.md` section 3. The screen
  `howto` of the app is `rules` now; the dev scene `/?menu=rules` replaces `/?menu=howto`.
- **Shots.** `mise run shots -- --grep hint` takes the five hints (and the CP version of H3) pinned over the scene
  `artery` (`?hint=<id>[,<node>]`, `src/dev/hintPin.ts`); `screen-rules.png` is the reference page. The e2e test
  opens Rules from Charter and plays the first match to H1, across a reload, to "Turn off hints" and its end.

This answers Q2 as its default (the hints only in the first match) and leaves the other questions as they are.

### 7.13 Review 4 as built (#1047)

The owner played the merged chapters and found cards ahead of the map, rings over the elements they named, no time to
watch production, and a Sheet whose buttons moved. The principles, applied to every chapter: P1 a card speaks only
about what the player sees; P2 a card goes once the player did what it asks; P3 the element a card names is lit
itself; P4 a named terrain flashes as an area; P5 a focus phase follows a card that explains production; P6 the
Sheet's buttons stand still.

- **The cause of P1**, measured in the browser: the map is drawn `delayTicks` (2) behind the newest snapshot
  (`net/snapshotBuffer.ts`), and while a chapter waits at a card no snapshot comes, so the map froze one or two ticks
  before the tick of the event (I.4 showed at render tick 63, the capture at 65, the army still on the road; I.5 stayed
  over tick 64). The card itself came with the event's tick. And a capture is a flood of 1 s after its snapshot, a
  capture after a fight waits for the winner's walk in (`render/walkLayout.ts`), a round's shots land over a share of
  the next round: all of them after the event's tick.
- **The fix**: the message carries the tick the beat began (`TutorialMsg.tick`); the coach (`tutorial/coach.svelte.ts`)
  shows a beat once the map has drawn that tick (`onRender`, called by `TutorialSource.frame()` with the frame's base
  tick; after 3 s it shows anyway, so a map that draws nothing never holds a chapter). While the server holds a
  chapter (`paused`), the snapshot buffer may run up to the newest snapshot (`SnapshotBuffer.held`, set by the
  session from the `tutorial` message), so the map reaches the tick of the card; after the hold it waits there until
  the snapshots are ahead again and never runs back. The beats whose cards name an animation begin after it, on the
  server (`after`, deterministic): captures 12 ticks, rounds 10, a capture after a fight 25 (section 4.0); the
  "Verified" lines of section 4 give the new ticks. The pause and the locks change at the server's tick; only the card
  and the gate wait for the map.
- **P2**: `TutorialCoach` hides the card and its marks after Continue (a `continue` card that asks for no order) and
  once the orders its `allow` asks for stand (`standingOrders`: the accepted commands, a cancel taking one back;
  `acts` of the beat, A2.2 two); a UI beat asks for the command of the server beat it stands in. A card without a
  pause that answers the player's order (`on.accepted`, or the event `rally_walk_paid`: IV.4, A1.3, A2.3) shows no
  card at all (`TutorialCoach.#done`); a comment on an event (A1.4, V.3, V.6) stays. IV.F keeps its card after Continue until the plan is given.
- **P3**: the marks `capacity`, `warehouse` and `count` (`render/coachMarkView.ts`): each segment of the capacity ring
  rimmed in ivory on a casing with a faint wash; the warehouse row and the count under a group in an engraved capsule
  with a lozenge at each end; a glow behind breathes with the Compass. I.3 lights Ashford's segments, II.3
  Westmarch's warehouse row, I.6 and IV.2 the range under the enemy's helmet; the Compass rings of places stay where
  the card names a place.
- **P4**: the marks in turn draw no rings any more: the territory cells of the terrain named now get an ivory wash that
  pulses twice in its 2 s and an engraved outline along the region's edge; its label comes up over its first place and
  stays. I.6 (the forest of Elmstead), I.7, V.1, V.2 and V.4 use it.
- **P5**: focus beats in II (CP, the capital's charges on the roads, Westmarch's warehouse), III (the factory paid and
  the roads refilling Millbrook), IV (Ashwood refilling) and Advanced 2 (after each card). The map is dimmed to 55 %
  over 0.6 s but for circles round the places and bands along the roads (an inverse mask), each place rimmed; a HUD
  piece keeps its outline. No focus after III.4 (the new factory makes its first charge 40 s later, too long to watch)
  and none in I, V, A1, A2 (no production to show).
- **P6**: the line under the title keeps two lines on the chapter select and on the Sheet, and the Sheet's buttons
  stand at its foot, so they stand at one place on every chapter.

### 7.14 Review 5, batch 1 as built (#1053)

A player's feedback relayed by the owner (2026-11-14); this batch is the client's presentation, the chapters' content
(texts, beat order, maps, scripts) is batch 2. New principles, applied everywhere, not only where the player met them:
P7 a card never covers the arena of a fight nor the element it names; P8 no road mark where the map already draws an
arrow, a focus lights the charges moving on the roads; P9 the pace of a multi-part explanation is the player's.

- **P7, arenas.** The map reports the arenas of the fights it draws (`MapAnchors.arenas`, from
  `FightView.arenaCentres`: the plate and the badges over it, client px). The chapter card and the hint card keep
  clear of them at any cost (`placeCard`'s `hard` obstacles, a hundred times a plain one), and a card an arena comes
  up under is placed again (once per change of the arenas, so a crowded screen is not placed every frame). IV.6, IV.7,
  V.2, V.3, V.6, A1.4 and H4 use it.
- **P7, the bonus counter.** The counter over the target of a planned order (E held, `overlayView.ts`) stands over the
  Compass when a card rings that target (IV.3), not under its rings (`compassReach`).
- **P8.** A chapter's road mark lights each charge moving on that road where it is drawn (a thin ivory ring on a
  casing and a soft glow, `EntityView.chargesOn`), on a card and in a focus phase; no rails and no chevron (II.2,
  IV.5, A3.2, A3.5: the packets and the plan's ribbon are the map's own arrows). A focus phase is dimmed but for its
  places and a hole round each moving charge on its roads, no band along the roads. The rails stay for the first
  match's hints (H4, a fight on a road).
- **The warehouse row (II.3)** dims the map as a focus phase does, round the row alone (its capsule and a little
  more), and the capsule's rim and glow lie on it as before.
- **No "Paused" plate**: the card holds the player.
- **P9.** The terrains of a card are its pages (`CoachCard.pages`, with the slides' "Next" and "1 of 3"): the area of
  the terrain of the page flashes twice when it shows and stays outlined until the next page, the labels of the pages
  seen stay (`CoachMarks.turn`, `turnSince`). No timer is left in the marks in turn.
- **The action line** is full ivory, italic at weight 600 and 16.5 px, under a rule of the plate with an ivory
  lozenge before it (the chapter card and the hint card).
- **The threat of a planned order (V.4 and the main game).** The arc and the marching chevrons round a target faced
  the tangent of the ribbon at its tip; an enemy ribbon bulges up by the fixed arc (the enemy's path is hidden), so the
  tangent swung the mark round the city by about 40 degrees, to a side no arrow came from (in V.4 over Flatford's
  top, the arrow touching its upper right). They now face the point where the ribbon touches the target's ring, the
  side of the city the order comes from (`arrivalAngle(axis, target)`, a test on V.4's geometry).
- **The stance menu (III.6).** Played in the browser: the menu has the three stances, Balance current, Economy
  allowed, War locked (its icon, a dashed edge and a padlock), as the beat says. The current stance was told only by a
  7 px lozenge over its icon and a brighter edge, so it read as one more offer beside Economy; and the padlock was
  grey on the dark plate. The current stance's sector now has a lit plate and the step lozenge of "now" (a lozenge in
  a halo, ruled either side); the padlock is ivory and a quarter larger. The radial is the main game's too.
- **The threat and the counter clear of the Compass.** A Compass round a place keeps the threat of a plan on it (V.4)
  and the bonus counter over it (IV.3) outside its rings: both stand at its reach (`compassReach`), and the head of a
  plan's ribbon stops before them.

### 7.15 Review 5, batch 2 (the content) as built (#1054)

The principles the player feedback of 2026-11-14 added, as far as the content goes: P10 what was taught stays usable
later unless it breaks the script; P11 show, do not tell. The presentation (P7 a card never covers an arena, P8 no road
mark where the map draws an arrow, P9 the player's pace) is #1053 (section 7.14).

- **Format** (`gow_protocol.tutorial`): `Chapter.cp_ticks_start`, `Chapter.always`, `Beat.clock`, the trigger
  `{"ui": "menu", "node": X}` and the mark `{"enemy": X}` (section 7.3); `Chapter.ui_after` never carries the clock
  over. `TutorialMsg.clock_end` and `by_clock` (`PROTOCOL_VERSION` 56).
- **Server** (`gow_server.tutorial`): `TutorialDirector.prepare(match)` sets the CP progress before the first tick (the
  runner calls it); `admit` admits an `always` command without ending a pause or counting it (`Admission.entry =
  ALWAYS`); a beat with `clock` sets the tick it runs out, and `observe` makes the chapter done (`by_clock`) when it
  does, so the runner queues the scripted side's `Forfeit` as for a goal.
- **Client:** the coach walks a UI beat on an open city menu (`TutorialCoach.onMenu`, fed by the order controller's
  city menu), allows `always` commands in `allows` and `allowsFacts` (so the stance chip is open), and passes
  `clock_end` to the HUD (`HudState.setClockEnd`: the top bar's timer counts to it); the Seal says "Time ran out, and
  you won on victory points." when `by_clock`. The map draws a Compass on the enemy figure an `enemy` mark names
  (`EntityView.enemyFigureOn`). `{esc}` in a card is the Esc key cap.
- **Maps:** `tut-build` Fernhill 3/3 (version 2). No other map changed: the refill after Ashwood is quick with the new
  order of chapter IV (Q6).
- **The walkthrough** (`mockups/tutorial-walkthrough.html`) still shows the cards of round 5 and review 4; this
  document is right where they differ (section 8). Its frames need the chapters replayed and redrawn, a job of its
  own.

### 7.16 Review 6 as built (#1059)

The player feedback of 2026-11-15 and the owner's rule on text (section 1, "Review 6"). New principles: P12 a sentence
is complete (who gains or loses what; longer is fine), P13 one asked action per card and a build in two steps.

- **Chapter files.** `building.json`: III.3W and III.5W gone, III.6 a UI beat on Millbrook's menu (the factory in two
  steps), III.8 allows `{"set_stance": {}}`. `attack.json`: IV.2 (rounds) and IV.3 (no leaving a fight) after IV.1, the
  old IV.8 and IV.9 gone, IV.6 and IV.12 cards without a pause or a mark (the waits) instead of the focus phase
  IV.10W, the beats renumbered 1 to 13. `defence.json`: V.5 a UI beat on Flatford's menu (the fort in two steps), the
  beats after it renumbered. No map, ruleset, simulation or protocol change: every beat uses an existing trigger
  (`continued`, `ui: menu`).
- **The click target** (III-a): checked in the code, the lit area on hover is the area a click opens the menu of
  (section 4.3); no code change, the act lines name the city.
- **Client:** the step lozenges of a chapter with more than ten cards are smaller and closer (`.steps.dense`,
  `hud/TutorialCoach.svelte`), so chapter IV's thirteen keep beside the kicker inside the plate; the Seal's lessons
  wrap (section 4.10). A card without a mark stands at the top right without a leader (as before).
- **Texts:** every Seal lesson, the clipped cards (II.4, II.5, III.5, III.7, III.8, V.1, V.3, V.4, V.6), the act
  lines that said "ring" or "Now take", and the intros that were a slogan (IV, A1, A2); `tutorial.building.goal3` is
  "Change your stance". The first-match hints were read again and kept (each already a full sentence).
- **Tests:** the documented ticks of III (both Economy and War at III.8), IV and V on the runner
  (`test_tutorial_chapters.py`), the format of review 6 (`test_tutorial.py`), the gate, allow and coach of the
  renumbered beats and the two-step builds (`tutorial.test.ts`), the e2e texts (`e2e/tests/tutorial.spec.ts`).
- **Every chapter was played to its end in a headless browser** against an agents' stack, one PNG per card, act line
  state and Seal (the PR lists them). The walkthrough page (`mockups/tutorial-walkthrough.html`) is not regenerated;
  this document is right where they differ.

### 7.17 Review 6, pass 2 as built (#1062)

The two critics' reports of 2026-11-15 (section 1, "Review 6, pass 2").

- **Texts** (`apps/client/src/i18n/en.ts`): the cards, act lines, intros, goals and lessons of all eight chapters,
  four new act lines (I.5, IV.13, V.6, A3.4), the first-match hints H1, H3, H3cp, H5 and the exit dialog; outside the
  tutorial `rules.vision.text` (it said a forest sees plains exactly, against DEC-21's table) and `rules.supply.text`
  (a dangling "them"). Information on a card that never shows (P2) moved to one that does: the bonus shots come from
  the warehouse (IV.9 into IV.8), the nearer group waits under the hourglass (A1.3 into A1.2). A2.2's act line now asks
  to click on Highhold first: setting the rally point lets the city go, so "Press R twice" recruited nothing.
- **The city menu** (`app/LiveMatch.svelte`, `TutorialCoach.keepsMenu`): a new card closes an open city menu it does not
  point into (III.5 asked to open Millbrook's menu while Fernhill's stayed open from the recruit); a card that marks an
  item of that menu (III.1, III.2, III.4, V.4, A2.1) keeps it.
- **Map** `tut-group`: Ashwood is a medium city (capacity 6, was a small city of 4), so the gathered group of 5 that
  takes it is not over capacity while A1.5 and the Seal show. The fight and its ticks are unchanged (section 4.6).
- **The blank intros** of the critics' shots (IV, V, A1): see the PR of #1062.
- **Every chapter was played to its end in a headless browser** against an agents' stack; the walkthrough page is not
  regenerated.

### 7.18 The attention review as built (#1075)

The owner's decisions of section 1, "Attention review".

- **Chapter files:** `units.json` without I.3; `attack.json` without IV.2, IV.3 and IV.12, IV.4 on Continue of IV.1,
  IV.10 without a pause; `defence.json` V.2 without a pause, V.3 with `continue`; `group-orders.json` without A1.4. The
  beat ids of review 6 are kept (section 4.0, "Beat ids"). No map, ruleset, simulation or protocol change: the ticks of
  every chapter are the same (`test_tutorial_chapters.py` plays them).
- **Client:** `hud/ChapterSeal.svelte` shows the result and the buttons (the list of lessons, its style and
  `lessonsOf` of `app/tutorial/texts.ts` are gone; the buttons stand 30 px under the title or the VP line). Two fixes
  the cuts exposed, found in the browser play:
  - **A1.5 before the Seal.** A1.5 begins at 246 and the match ends at 247; the map is drawn two ticks behind the
    newest snapshot, so it may never draw 246, and then the card waited for its 3 s fallback while the result came
    at 1.7 s and covered it. A race already before (the e2e test stopped at A1.4, so it never saw it); the browser
    play of #1075 lost A1.5 to it. `TutorialCoach.finish` now shows a beat still waiting for its tick at once (the
    match is over, no later tick will be drawn), so A1.5 always stands with Continue before the Seal.
  - **A card keeps the notices clear.** IV.10 now stands while the game runs, and the notice "The enemy captured Old
    Mill" came in under it. The chapter card keeps clear of the notices and room for one more, and a notice that
    comes in moves it, as the first match's hint card does (`hud/TutorialCoach.svelte`).
  - III.7 marks the factory counter only (its Millbrook mark went with the sentence about Millbrook), so the card
    stands by the counter it names.
- **Texts** (`apps/client/src/i18n/en.ts`): the 24 `lesson` keys and the texts of the cut beats removed; the intros of
  II, III and A2, III.3, III.7, III.8's act line, IV.1, IV.4, IV.11, A2.2, A3.2 and the first-match hint H2. Every
  sentence kept is whole; the before and after table is in the PR.
- **Tests:** the runner's ticks of I, IV, V and A1 (`test_tutorial_chapters.py`), the loop's pause on I.4 instead of
  I.3 (`test_tutorial.py`), the shape of the cuts (`test_tutorial.py` of the protocol), the coach streams and the step
  count (`tutorial.test.ts`), the e2e texts and the Seal without lessons (`e2e/tests/tutorial.spec.ts`).
- **Every chapter was played to its end in a headless browser** against an agents' stack; the walkthrough page is not
  regenerated.

### 7.19 The rewrite of chapters I to V as built (#1092)

The texts, the moments and the marks of the owner's decision of 2026-12-29 are the tables of sections 4.1 to 4.5; the
Advanced chapters keep their texts and take over the card, its place and the click that goes on.

- **Chapter files:** the beats of I to V are numbered through (8, 6, 7, 11, 6). New in the format: `subject`, `areas`,
  `until`, `lasts`, `still`, the marks `order`, `stance`, `warning`, `bonus`, `fight`, `recruit`, the `click` of a mark and
  the view fact `left`; gone: `turns`, `slides` and the UI trigger `menu`. `TutorialMsg.ended` says that a text had its own
  end. `PROTOCOL_VERSION` was raised. No rule, map or script of an opponent changed, so the ticks of the simulation are
  those of before.
- **Server** (`gow_server.tutorial`): the end of a text (`until`, `lasts`), and a chapter does not end while a stop is up:
  I.8 comes in the moment the last goal holds.
- **Clicks of an order.** The mark of an order goes on with the player: the group, then the place; the city, then the item
  of its menu, then the road. The coach counts them from the selection and the open menu, so a step back (a menu closed, a
  selection dropped) lights the click before again; I.2 goes back to I.1 when the group is let go and no order came of it.
- **A stop in a fight** (`net/snapshotBuffer.ts`, `hold`, `runOn`): the map plays on to the tick of the stop and `still`
  ticks past it, then holds. The shot of the round is on its way or has just struck while the text stands, and goes on
  from there with the click.
- **A click anywhere** (`hud/TutorialCoach.svelte`): press, release and click are taken before the map and the interface
  see them; so are Enter and Space. The line of the card is a real button for a reading aid.
- **The place of the cards:** section 8.1. The hint card of a match is placed by the same code.
- **The rings of the Compass** lie under the places and their names (the bottom of the `groups` layer), so a ring never
  cuts a name.
- **Tests:** `test_tutorial_chapters.py` plays I to V and compares every moment with the event or the state the tables name,
  never with a number of ticks; `cards.spec.ts` checks the place of every card (section 8.1).

### 7.20 The chapter screens as built (#1104)

The result and the chapter select of round 7 in the look of `ui-style.md`, section 95. Client only: no protocol, server or
simulation change.

- **Files:** `app/tutorial/Charter.svelte` (the three forms, the slab, the keyboard), `CharterSeal.svelte`,
  `CharterDetail.svelte`, `ChapterMap.svelte`; the geometry and the movement of the slab in `charterRoad.ts`, the map
  crops in `crops.ts` (`crops.test.ts`: no place is cut on any card); `hud/ChapterSeal.svelte`. `ChapterSheet.svelte` and
  the screen `chapter` are gone. The map of the first match comes from the server like every map
  of the pool (`AppState.firstMatchMap`): its card is empty until it is there.
- **Where a result leads:** `wayOn` (`tutorial/progress.ts`): the next chapter on its road, done or not; after V the first
  match unless it was played; else the chapter select.
- **A start** is one function (`AppState.startSeat`) for every button. The screen that asked shows "Starting…" and its
  other ways rest, so an answer never takes the player away from a screen they have gone to since. It answers with the
  line of a failure; a match that still runs has a line of its own that points to the main menu.
- **The way back:** the seal is pressed and the road opens only when the chapter was done for the first time, and once: the
  rules and the profile come back to the chapter select at rest, on the chapter that was chosen.
- **Progress that did not load** is asked for again when the chapter select opens; what was reached meanwhile is kept.
- **Different from the page:** the button of the first match is named "Play: First match" for a screen reader (its caption
  is "Play"); a failure in the narrow forms takes the place of the goals or stands over the button, so `Start` stays in
  view; the focus ring on the chosen seal shows only to somebody at the keyboard; the Compass turns once per visit.
- **Tests:** seal states, `wayOn`, starts, failures and the way back (`tutorial.test.ts`, `appState.test.ts`), the screens
  (`Charter.svelte.test.ts`, `ChapterSeal.svelte.test.ts`), the flow in a browser (`e2e/tests/tutorial.spec.ts`).

---

## 8. The look [accepted 2026-11-13]

> Round 7 (section 1, built by #1104) dropped the chapter intro (Sheet) and changed the Seal and Charter; their look since then is `ui-style.md`, section 95.

[`mockups/tutorial.html`](mockups/tutorial.html): self-contained (the fonts are the client's own, SIL OFL), on frames
of the real client: every chapter frame is the chapter map of section 4 (baked like a pool map) played on the
simulation by its script and drawn by the client; the first-match frames are dev scenes of the artery map and one
`tut-group` moment (a place over its capacity). It shows only the chosen variants, one large view, with a switch per
piece and per moment; the state is in the address (`#el=card&m=IV.5`).

| Piece | Chosen | Round 1 alternatives (dropped) |
|---|---|---|
| Hint card of a chapter | **Leader**: a plate tied to its place by a ruled leader, the chapter and its step lozenges in the head, the action under a rule; "Click anywhere to continue" as the last line of a stop (#1092) | Tablet, Banner |
| Goal mark on the map | **Compass**: a double ring, the four compass points turn once and stop; on a road two rails and a chevron (since review 5 only for the first match's hints: a chapter's road lights its moving charges, 7.14); on the HUD an outline with corner lozenges | Lantern, Burin |
| Chapter intro (removed in round 7) | **Sheet**: a stone sheet on the blurred main screen, the goal list and a crop of the chapter map with the goals ringed; no row of chapters (round 5) | Plinth |
| Chapter result | **Seal**: a stone window over the chapter's last moment, the seal (a lozenge with the chapter numeral), ~~three lessons~~ (removed by #1075), two buttons: All chapters (primary) and Replay chapter (secondary; round 4) | Page |
| Chapter select (round 5) | **Charter** (`mockups/tutorial-roadmap.html`): a stone sheet of seals under the client's top bar; the main rule I to V ending in an arrow at the first match's seal (the enemy star, a minium rim), the Advanced rule dropping from it after V to its three seals; a seal is an empty dashed seat with a lock while closed, a dark seal while open, the Compass on the next, pressed in ivory with the check lozenge when done; the detail under the seals with Start, "First match" and "Rules" | Road (accepted in round 2, replaced), Campaign, March, Cards |
| Entry popup (round 5) | the client's stone dialog: "How to play", "New to the game?", one line, "Start the tutorial" (primary), "Not now", the checkbox "Don't show again" (an engraved box, an ivory check) | the forced intro of round 1 |
| Hint of the first match | **Leader**: the chapter card without the step lozenges, with "Turn off hints" | Toast |
| Paused (round 3; removed in review 5, 7.14) | **Plate**: a small stone plate at the bottom centre of the map (PR 2, as the walkthrough), the pause glyph and "Paused", ivory on the casing; the frame under it unchanged (nothing is dimmed: the card asks the player to look at it) | |
| Locked (round 3) | the radial's existing disabled style, icon only, plus a small lock; the top-bar chip at 40% with the lock at its corner | |

Checked with `design:design-critique` and `design:accessibility-review` in round 1 (contrast of every text pair
6.9:1 or more, marks ivory on a dark casing, never a player or alert colour; motion stops by itself and "Less motion"
holds it still); rounds 2 to 5 keep those tokens (round 5 checked the popup, Charter and the new chapter again; the
findings are in its PR).

**The walkthrough** [`mockups/tutorial-walkthrough.html`](mockups/tutorial-walkthrough.html) (for the owner's review of
every screen and every text before any code): the whole flow in the chosen look, 76 screens, each with a stable id
(`E.1` the main screen with the entry popup, `E.2` the main screen after "Not now", `R.1` to `R.3` Charter at the first
visit, in progress and finished, `R.4` the rules reference; per chapter `<chapter>.0` the intro, `<chapter>.<beat>`
the beats of section 4 (`IV.2`, `IV.2b`, `IV.2c` the three slides), `IV.F` the one failure, `I.L` the leave dialog,
`.S` the Seal; `H1` to `H4` the first-match hints). Previous and next (arrow keys too), a jump
list of every screen, the buttons of a screen go where they go in the game, and "Show triggers" shows the trigger or
the goal check, the pause, the allowed commands, what is shown, and the tick of the frame. Every chapter frame is the
player's view at the tick of its beat on the simulation (the scripts of section 4, "Verified"), drawn by the client
with the gating of section 4.9 (hidden pieces hidden, locked controls in the locked look; temporary dev scenes, not
committed); the hint frames are a `narrows` match of a bot against `smart_turtle@easy`; the frames are WebP
(`assets/tutorial-walk/`). The cards are placed where they cover no place and no name. The walkthrough follows this
document; where they differ, this document is right and the page is fixed.

### 8.1 Where a card stands (#1092)

The owner's criterion: **the text windows must not cover the interface.** One rule for the chapter cards and the hints of
a match (`tutorial/cardPlace.ts`, `cardPlacer.ts`, `cardScene.ts`, `cardPlaceState.svelte.ts`).

**Never covered**, at any step, at any size of the window, also after the camera moved, a menu opened, a notice or a
fight came in under a standing card:

- the interface: the top bar, every panel, the banner, the warnings, the notices with room for the next one, the signs at
  the edge of the screen, the band of the own capital in danger (ui-style, #1089), the renderer's plate;
- an open menu of a city, a group or the stance;
- what the player must click: every click of the order, not only the next one. A hint of a match asks for no order, and
  the player may give one at any moment: its card never covers an own group (the place it stands in, or the whole road it
  walks or fights on), so no click on it is lost (#1146). The own places and those a road away from an own group are kept
  free as the room of the next menu is (below), as long as there is a spot beside them;
- what the text is about (`mark`, `subject`, `areas`): the place with its helmet, name, badges, warehouse row and
  recruiting stack, the road, the arrow of a planned order, the enemy group on the road, the terrain labels;
- every fight on the map with its line-ups and the groups that wait before it.

The card is always whole inside the window.

**What gives way**, in this order, when there is little room:

1. the closeness: the card may stand further off, the leader still points at its target;
2. the places and roads the text does not name may be covered (as few of them as can be);
3. the card takes another shape (wider and lower, or narrower): 340, 268, 460 or 620 px at the interface
   scale 100 %; the type never gets smaller;
4. while the match stands still and the camera shows the whole map, the camera draws the map up from the lower edge;
5. the card goes to a strip along the lower edge, and the view of the map shrinks by the strip.

Steps 4 and 5 are for the chapter cards only.

**A hint waits** (owner, 2026-12-30): a hint of a match never moves or shrinks the map. With no spot after step 3 it is
not shown and does not count as seen; it waits while its reason holds and shows when a spot appears. The reason, by the
player's own view: H2 a place over its capacity and H7 an enemy planned order, as their triggers; H3 an own city's
warehouse is full, or the CP are not below what they were when the hint began to wait; H4 and H6 the fight goes on; H8
the place is still cut off; H9 a recruit of that city has no charge; H1 the whole match. With the reason gone the hint
is let go, and its next case can show it. A waiting hint holds up no other: the others are tried meanwhile, a new case
first, then by urgency (the order of section 5 forbids nothing here: it decides between cases, it does not queue them).
A card that stands and loses its last spot goes away for good, as closed (it was seen), so it cannot flicker.

Room is also kept for the menu the next click will open, as long as some shape of the card has a spot beside it.

**A card is still.** A good place that stands is worth more than the best one: a card moves only when something it must not
cover has been under it for 150 ms. It looks for a place once the map has come to rest. The room made by steps 4 and 5
stays until no card shows, so the map does not jump between two cards.

**The check** is automatic: `e2e/tests/cards.spec.ts` plays every chapter through by its cards and at every step compares
the rectangle of the card with those of the interface, of everything the beat marks or is about, and of the fights, at
960 x 600, 1280 x 720 and 1920 x 1080 px; with the interface scale 150 % (ui-style.md, section 67) again at the last
two. The rectangles of the map come from the page (`window.cardRects`,
`tutorial/cardRects.ts`); the list of what counts as interface is the test's own.


---

## 9. Open questions

The defaults are in force until the owner changes them.

- **Q1.** The first match on `narrows` (29 nodes, the smallest pool map)? **Default: yes.** Alternative: a generated
  small map.
- ~~**Q2.** Hints only in the first match? **Default: yes.**~~ **Settled 2026-12-29 [accepted], not implemented yet
  (#1092):** a hint shows at the first case in any match, once per account (section 5). Until #1092 the game shows hints
  in the first match only.
- **Q3 (changed in round 5).** Who gets the entry popup? **Default: every player who has played no match and has no
  tutorial progress**, a guest or an account, at each entry until a chapter is done, the first match played or "Don't
  show again" ticked. Alternative: guests only (round 1's forced entry), or once only (no repeat after "Not now").
- **Q4.** Round 1's H8 "Strike together" became the Advanced chapter "Group orders"; the first match only points at it
  (H4) when that chapter was not played. **Default: as written.**
- **Q5 (changed in round 4).** Ruleset numbers in `ruleset_public` only where a text needs them. **Default: none
  added**: no card quotes a ruleset number, and the rules reference leaves the starvation pace out (the countdown mark
  shows it); the capital's VP multiplier is not quoted. Alternative: add `starvation` and quote its pace in the
  reference.
- ~~**Q6.** Chapter IV is the longest (about 64 s of play: the group waits about 22 s to fill up before the capital).~~
  **Settled by review 5:** with the head-on attack first, Ashwood falls later and the roads have filled meanwhile: the
  group is full 3.3 s after IV.10 (no map change needed).
- **Q7.** Chapter III asks for four things (factory, barracks, recruit, stance). Keep all four in one chapter, or move
  the stance to chapter II? **Default: keep** (the stance is the throttle of what III builds).
- **Q8 (changed in round 3; the first match changed by round 7, #1104).** On Charter a main chapter opens when the one before it
  is done; the first match opens when V is done; **the Advanced chapters open when V is done** (round 2: from the start), since they use CP, fights and
  recruits (Advanced 2: fights and the warehouses of II). Alternative: every chapter open from the start, each starting
  with the HUD of the chapters before it whatever was played.
- **Q9 (new).** Chapter I starts at the CP cap (`cp_start`), so the hidden CP never refuse its orders (at the ruleset's
  3 CP the fourth order of a player who tries the cancel is refused). Alternative: a separate `rulesets/tutorial.toml`.
- **Q10 (new).** A locked command is refused with the existing `INVALID_ARGUMENT`. Alternative: a new code `LOCKED`
  (no schema change, one more alert key).
- **Q11 (new).** An action card waits for its command (`pause: action`), so the tutorial never rushes the player and
  three failure branches of round 2 are gone (II starving, V's late answer, A2's walk without CP). Alternative: action
  cards run, with those failure cards back.
- **Q12 (new).** The server walks the beats and names them in a new `tutorial` message (one protocol bump). Alternative:
  the client walks them and asks the server to pause and resume (the private pause without limits); then the server
  cannot lock per beat, only per chapter.
- **Q13 (new, round 5).** I.5 offers the cancel on the way to Elmstead and does not require it. **Default: as
  written** (no beat sends the army somewhere only to call it back). Alternative: a required cancel of a march to a
  place that is not a goal (Reedwick), then Elmstead.
- **Q14 (new, round 5).** The Advanced chapter is named "Supply distribution" (the eyebrow already says "Advanced") and
  comes third on the Advanced rule. **Default: as written.** Alternative: the owner's "Advanced supply distribution",
  or first on the Advanced rule (it deepens chapter II).
- ~~**Q15 (new, round 5).** IV.2 does the math for the most the range "1-2" allows.~~ **Settled by review 5:** the
  slides are gone; the player sees the head-on attack bounce (IV.3).
- **Q16 (new, review 5).** A planned order on Stormcrown (IV.11, allowed by decision 2) cannot gather in time: the
  chapter's charges went into the first attack, its refill and the plan on Ashwood, and the capital's next charge comes
  later than the clock, so a plan of +2 or +3 gathers until the clock runs out and the chapter ends as won by VP (a +1
  plan takes the capital at 1041 of 1069). **Default: as built** (both orders end in a win; the ordinary one at once).
  Alternative: a stocked city near Ashwood (the map-format extension of 7.1, a DEC note), so a plan there gathers too.
- **Q17 (new, review 5).** Chapter IV's clock starts with IV.11 (IV.10 before review 6; Ashwood taken) and runs one minute of simulation
  (the cards' pauses stop it). **Default: as built.** Alternative: start it with the chapter.
- **Q18 (new, review 6).** Advanced 2 keeps its focus phases (lit charges on the roads), though no chapter after II
  has one: the chapter's subject is the supply flow. **Default: keep.** Alternative: cards only, as IV's waits.
- **Q19 (new, review 6).** No card fills the waits of chapter III (the barracks being built, 8 s; the factory, 10 s):
  the build marks show the progress, and the factory's wait follows the player's own order (P2: nothing is written
  while an order of the player plays out). **Default: no card.** Alternative: a card without a pause like IV.6
  ("Wait until the factory is built.").
