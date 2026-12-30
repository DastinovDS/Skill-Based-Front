# The newcomers' test

3 to 5 people who have never seen the game. Each plays the tutorial chapters I to V and then the First match (the
Easy bot), on their own computer, over a link. About 40 minutes each, one person at a time or separately.

## What you prepare

- `GOW_GUEST_RATE_LIMIT=100 mise run stack`: behind the tunnel all visitors count as one address (10 new guests an
  hour by default).
- The players open the permanent address of the owner's stack (a named tunnel, the same every time). `mise run share`
  is only the fallback when that address is down: it prints a new `https://...trycloudflare.com` link on every run,
  and anyone with it reaches your stack.
- Do not run `mise run stack` while somebody plays: a restart ends the running match.
- The Mac must not sleep: `caffeinate -dims` in a third tab, power plugged in, lid open.
- Do not run `stack:reset` until you have copied the replays (below).
- A call with the player sharing their screen. Ask before recording it.
- Call the players P1 to P5 in all notes; no names in the repository.

## What the player hears

Say exactly this, and no rule of the game:

1. "This is an early version of my game, and I am testing the game, not you."
2. "Please think aloud; I will not answer questions about the game while you play."
3. "If something looks broken, press F8 (on a Mac laptop Fn+F8) and carry on."

A new guest is offered the tutorial by the game. Ask them to start it, play the five chapters and then "First match".

## How to watch

Say nothing and do not explain. Do not point. If they are about to quit, say "Read what is on the screen"; if that fails,
give one fact and mark it "helped". Write down the match clock or the step, what they did and what they said.

| Player | Where (chapter and step, or match time) | Stopped / asked / guessed wrong | Their words | Helped? |
|---|---|---|---|---|
| | | | | |

| Chapter | Watch for | P | minutes | passed alone? |
|---|---|---|---|---|
| I Units and movement | clicking a helmet and then a place; why a capture costs a charge; what "turn back" is | | | |
| II Map and economy | command points; where charges come from; the warning sign; taking Coldwell back | | | |
| III Building | the city menu; recruit; the factory; opening the stance menu | | | |
| IV Attack and fight | reading the fight; the planned order (hold E, turn the wheel); the clock | | | |
| V Defence | Fortify road on the right road; sending help | | | |
| First match | their first goal; what they never use; how they react to an attack; why it ends | | | |

## What the game records by itself

- **The client's own errors** (#810): console errors and warnings, refused commands, frames later than 200 ms,
  snapshot gaps, WebSocket closes. `F8` also sends a timeline of the last minute. It holds no list of what the player
  clicked, so your notes are the record of what they did. One match: `mise run logs <match>`; the file with everything:
  `docker compose exec -T app cat /client-logs/client.jsonl`. The volume survives `stack:reset`.
- **The First match** has a replay: watch it from the result screen or the profile (keep the address `?replay=<id>`).
  Take a screenshot of the result screen.
- **Numbers of a match** (`gow-bots stats`: stance timeline, charges, commands and APM, planned orders, fights):
  copy the command logs out, then run it on a player's match:
  `docker compose cp app:/data/replays/. playtest-replays/` and `mise run stats playtest-replays/<id>.jsonl.gz`.
  The server keeps 5 replays per account.
- **Chapters have no replay.** Only your notes and the errors above tell what happened in them.

## The questions (five minutes, after the play)

Send them right after the First match, or ask them aloud. No answers, no hints.

1. What were you trying to do to win?
2. Two groups meet in a fight. What happens, and what decides who loses units?
3. Where do charges come from, and how do they reach your units?
4. What changes when you change your stance?
5. How did your last match end, and why do you think it ended that way?
6. What did you want to do that you could not do, or did not know how to do?
7. Which things on the screen did you not understand?
8. Tell me about one moment you remember. What happened, and how did you feel?
9. Would you play again? Why, or why not?

## Putting the answers side by side

| Question | P1 | P2 | P3 | P4 | P5 |
|---|---|---|---|---|---|
| 1 goal | | | | | |
| 2 fight | | | | | |
| 3 charges | | | | | |
| 4 stance | | | | | |
| 5 why it ended | | | | | |
| 6 could not | | | | | |
| 7 not understood | | | | | |
| 8 moment | | | | | |
| 9 again | | | | | |

**The fight question (2)** is correct when the player says, in any words: a charge is one shot; equal shots cancel
without deaths; a spare shot kills an enemy unit. Mountains and plains are a bonus. The bar of #88 is 70 %: 3 of 3,
3 of 4 or 4 of 5. #88 counts after two matches, so ask for a second match if they are willing.

**One person or the game?**

- One person stopped once and got past alone: note it, change nothing.
- Two or more stop, ask or believe the same wrong thing, or one cannot get past: the game does not say it.
- Then open that step or screen. If the text is there and they skipped it, the problem is where or how it is shown
  (too long, hidden, gone too soon). If it is not there, the game is missing it.
- A wrong answer in the questions with no stop during play still counts: they got through without understanding.
