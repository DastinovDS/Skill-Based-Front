"""Running matches: ``MatchRunner`` (one asyncio task per match) and ``MatchManager`` (SRV-02).

AGENTS.md, sections 5.1 and 5.2. Every match is one task of the single server process. Its tick
loop reads time only through a ``Clock`` (tests use ``ManualClock``). A tick is synchronous, with
no ``await``: the commands queued since the last tick are applied at its start, ``Match.step``
runs, and every connected player gets its acks, visible events and snapshot (``gow_protocol
.convert``) in its ``Outbox``. The connection (SRV-03) sends them; the tick never waits for it.
The snapshot is a ``SnapshotFrame``, encoded straight from the view without validating the wire
models (#155); with ``validate_snapshots`` (the server outside ``prod``) every frame is also
decoded and validated, and an invalid one crashes its match like any bug.

A loop more than 3 ticks behind (GC pause, suspended VM) restarts its schedule from the current
time instead of catching up with a burst of steps. A paused match waits for ``resume()`` and
then starts its schedule anew.

Disconnects (DEC-05, #49, SRV-04): a player without a connection has ``reconnect_window_s`` to
come back (the match goes on meanwhile, also before the first connection). When the window runs
out the runner queues a ``Forfeit`` command for that player like any other command, so the
technical defeat is in the command log and the replay stays reproducible; ``match_end`` then says
``disconnect``. Rated matches have no pauses; in a ``private`` one each player may pause once, for
at most ``pause_max_s`` (``request_pause``), and ``paused`` messages tell both players.

A match against a bot (SRV-06, #53): one slot is a ``BotSeat``. Its controller lives in the
server process and plays through ``gow_sim.match.Seat``, the driver ``run_headless`` and the
tournaments use too (#994): made from ``Match.rules`` (the periods of ``[map_tempo]``), called
every ``DECIDE_EVERY`` ticks inside ``step`` on the same ``PlayerView`` a human gets (a smart bot
that will not think on a call gets the figure ids of its view alone, ``Glancer``), its commands
resolved and numbered by the seat, applied like the humans' ones and logged. A decision
(``decide`` alone, not the projection) longer than ``bot_budget_s`` (1 ms, the section 12 budget
of a decision) is only counted (``bot_overruns``): the budget is a figure of a warm CPU, and an
idle core wakes up slow (a call every 500 ms ran 3 to 6 times longer than in a hot loop on the
reference machine and in Docker on it, #1033), so most calls of a healthy bot overrun it. What
protects the tick loop is a share of the wall time (``bot_share``, 2 %): every due call earns
``bot_share`` times the time between two calls, a decision spends its measured time (at most
``BOT_BURST_S``), and a call with an empty account is skipped and counted (``bot_skipped``).
A bot that decides within the share keeps its cadence, a slower one is thinned out in
proportion. The snapshots, the bot's view and the frames
reuse the vision of the step (``Match.view(reuse=True)``): nothing but ``Match.step`` changes the
state. The bot has no connection, so no reconnect window runs for it; its slot holds
``BOT_ACCOUNT``, which no account has.

A bot match that nobody connects to within ``connect_timeout_s`` (#412) is dropped as never
started: the runner ends without an outcome (``never_started``), its partial command log is deleted
and no frames are built; the lifecycle saves it as ``aborted`` / ``never_started``. Without this
a plain HTTP client could keep one bot match per account running until the reconnect window.

A tutorial chapter (#806, ``docs/design/tutorial.md``, section 7.5) is a bot match whose runner
has a ``TutorialDirector`` (``gow_server.tutorial``): ``submit`` hands it every command of the
player and answers a command the current beat does not allow at once with an ``ack``
``INVALID_ARGUMENT`` (the simulation never sees it); after every step it reads the player's
events, command results and view and names the beat in a ``tutorial`` message (also after
``welcome``). Its pauses are this runner's ``pause()`` and ``resume()``, not a player's pause: no
``paused`` message, no time limit, the player's own ``pause`` is refused; ``resume`` from the
player is the Continue of a card. When the chapter's goal holds the runner queues the scripted
side's ``Forfeit``. A chapter keeps no replay. A paused chapter still runs the connect timeout of
a bot match and the reconnect window.

A chapter steps no tick until its player's page has the map on screen (``show``, the client's
``shown``), so a page that freezes while loading misses no card. A page that never says it holds
the chapter for ``SHOW_TIMEOUT_S`` from its first connection, then the chapter runs without it;
the connect timeout, the reconnect window and leaving end the hold as before.

A runner given a ``ReplayWriter`` writes the command log of its match tick by tick (SRV-07);
``MatchManager`` hands a finished match to ``ReplayService`` for the frames file. A failing log
(a full disk) stops the recording and never the match.

The ``match_key`` of opaque ids is ``secrets.token_bytes`` and never leaves the process: it is
not logged and not part of ``repr``.
"""

import asyncio
import logging
import math
import secrets
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final

from gow_protocol import commands as wire
from gow_protocol.codec import SnapshotFrame
from gow_protocol.convert import (
    ack_msg,
    command_from_wire,
    events_msgs,
    match_end_msg,
    opaque_from_wire,
    reach_msg,
    snapshot_frame,
)
from gow_protocol.messages import AckMsg, PausedMsg, PlayerColour, ReachMsg, ServerMsg, TutorialMsg
from gow_server.alerts import Alerter
from gow_server.clock import Clock
from gow_server.colours import DEFAULT_PAIR
from gow_server.ladder import (
    CASUAL_NOTICE,
    Notice,
    RatingPlan,
    Settlement,
    end_notice,
    intro_notice,
    settle,
)
from gow_server.metrics import ServerMetrics
from gow_server.tutorial import Admission, CommandFacts, TutorialDirector, facts_of

if TYPE_CHECKING:
    from gow_server.replays import ReplayService
from gow_sim.analysis import ResultTally
from gow_sim.commands import Command, Forfeit, Ok, PlayerCommand, RejectCode
from gow_sim.maps import PLAYERS, MapDef
from gow_sim.match import DECIDE_EVERY, Controller, ControllerFactory, Match, Seat
from gow_sim.replay import ReplayWriter
from gow_sim.ruleset import Ruleset
from gow_sim.state import Event
from gow_sim.view import PlayerView

log = logging.getLogger("gow_server.matches")

MAX_BEHIND_TICKS: Final = 3
"""A loop further behind than this many ticks resets its schedule (AGENTS.md, section 5.2)."""

OUTBOX_LIMIT: Final = 4096
"""Reliable messages one player may have unsent before its connection is dropped."""

MATCH_KEY_BYTES: Final = 32

DEFAULT_WINDOW_S: Final = 60.0
"""DEC-05 default of the reconnect window and of a pause; the server settings override it."""

BOT_ACCOUNT: Final = 0
"""Account id in ``players`` of the slot a bot plays: account ids start at 1."""

BOT_BUDGET_S: Final = 0.001
"""Time a bot decision should take (AGENTS.md, section 12); a longer one is counted as an overrun
(``bot_overruns``), nothing more: a cold core makes most healthy decisions longer."""

BOT_SHARE: Final = 0.02
"""Share of the wall time a bot may spend deciding: 10 ms per call of 500 ms. A healthy hard bot
on a big pool map takes 0.3 to 0.9 ms warm and up to 6 times that on a cold core (#1033), so
about 1 % at worst; a bot over this share is thinned out."""

BOT_BURST_S: Final = 0.025
"""Most time a bot may save up, and most one decision is charged: a single stall (a GC pause, a
suspended VM) costs at most this, so one outlier never skips a call by itself."""

SHOW_TIMEOUT_S: Final = 60.0
"""Longest a chapter waits for ``show`` after its player first connected."""

_HOLD_POLL_S: Final = 0.5
"""How often a held chapter looks at its two timeouts."""

_EPS: Final = 1e-9
"""Float slack of the schedule: ten steps of 0.1 s are due at exactly 1.0 s."""

type Outgoing = ServerMsg | SnapshotFrame
"""What an ``Outbox`` holds: a message or an encoded snapshot (``codec.encode`` takes both)."""


class Outbox:
    """Outgoing messages of one player's connection (AGENTS.md, section 5.3).

    Two queues: the snapshot is a "latest only" cell (a slow client skips frames and never slows
    the tick down); everything else (``ack``, ``event``, ``match_end``, ``error``) is a reliable
    FIFO, sent before the snapshot. A FIFO longer than ``limit`` means the client does not read:
    the outbox is marked ``overflowed`` and ``get()`` stops, so the connection is dropped.
    """

    def __init__(self, limit: int = OUTBOX_LIMIT) -> None:
        self._limit = limit
        self._snapshot: SnapshotFrame | None = None
        self._reliable: deque[Outgoing] = deque()
        self._wakeup = asyncio.Event()
        self._closed = False
        self.overflowed = False

    def put(self, msg: Outgoing) -> None:
        if self._closed or self.overflowed:
            return
        if len(self._reliable) >= self._limit:
            self.overflowed = True
        else:
            self._reliable.append(msg)
        self._wakeup.set()

    def put_snapshot(self, msg: SnapshotFrame) -> None:
        if self._closed or self.overflowed:
            return
        self._snapshot = msg
        self._wakeup.set()

    def close(self) -> None:
        """No more messages; ``get()`` returns what is queued, then ``None``."""
        self._closed = True
        self._wakeup.set()

    @property
    def closed(self) -> bool:
        return self._closed

    @property
    def backlog(self) -> int:
        """Reliable messages not yet sent."""
        return len(self._reliable)

    def get_nowait(self) -> Outgoing | None:
        """The next message to send, or ``None`` if there is none now."""
        if self.overflowed:
            return None
        if self._reliable:
            return self._reliable.popleft()
        snapshot, self._snapshot = self._snapshot, None
        return snapshot

    async def get(self) -> Outgoing | None:
        """Wait for the next message; ``None``: closed and empty, or overflowed."""
        while True:
            msg = self.get_nowait()
            if msg is not None or self.overflowed:
                return msg
            if self._closed:
                return None
            self._wakeup.clear()
            await self._wakeup.wait()


@dataclass(frozen=True, slots=True)
class BotSeat:
    """The slot a bot plays, how its controller is made and the seed it is made with. The runner
    makes it for its match (``gow_sim.match.Seat.build``: the map and ``Match.rules``), so no
    caller can hand a bot the unscaled periods of ``[map_tempo]`` (#994)."""

    slot: int
    factory: ControllerFactory
    seed: int
    decide_every: int = DECIDE_EVERY
    """Ticks between two calls: every bot of a match ``DECIDE_EVERY`` (AGENTS.md, section 8);
    the scripted opponent of a tutorial chapter 1 (``gow_server.tutorialmatch``)."""


@dataclass(frozen=True, slots=True)
class _Queued:
    player: int
    seq: int
    cmd: wire.Command


class MatchRunner:
    """One match and its tick loop. ``players[slot]`` is the account id of player ``slot``."""

    def __init__(
        self,
        match_id: str,
        map_id: str,
        mapdef: MapDef,
        rules: Ruleset,
        players: tuple[int, int],
        clock: Clock,
        match_key: bytes | None = None,
        replay: ReplayWriter | None = None,
        *,
        private: bool = False,
        reconnect_window_s: float = DEFAULT_WINDOW_S,
        pause_max_s: float = DEFAULT_WINDOW_S,
        bot: BotSeat | None = None,
        bot_budget_s: float = BOT_BUDGET_S,
        bot_share: float = BOT_SHARE,
        metrics: ServerMetrics | None = None,
        rating_plan: RatingPlan | None = None,
        validate_snapshots: bool = False,
        connect_timeout_s: float | None = None,
        colours: tuple[PlayerColour, PlayerColour] = DEFAULT_PAIR,
        tutorial: TutorialDirector | None = None,
    ) -> None:
        self.match_id: Final = match_id
        self.map_id: Final = map_id
        self.players: Final = players
        self.clock = clock
        self.match: Final = Match(mapdef, rules, match_key or secrets.token_bytes(MATCH_KEY_BYTES))
        self.tally: Final = ResultTally(mapdef)
        """The result screen totals of both players (#824), fed with the events of every tick:
        ``Match.step`` keeps only the events of the last tick."""
        self.dt: Final = 1.0 / rules.tick_hz
        self.replay = replay
        """Writer of the command log; ``None``: not recorded, finished or the recording failed."""
        self.replay_complete = False
        """The command log of the finished match is whole, with its ``final`` record."""
        self.resets = 0
        """How often the loop fell more than ``MAX_BEHIND_TICKS`` behind and reset its schedule."""
        self.steps = 0
        self.lag_sum = 0.0
        self.lag_max = 0.0
        """Tick lag in seconds: how late each step started after it was due (AGENTS.md, 12)."""
        self.metrics = metrics or ServerMetrics()
        """Process-wide counters and histograms; ``MatchManager.start`` replaces the default."""
        self.colours: Final = colours
        """The colours of the players by player id, resolved at the start (DEC-49, item 2); every
        ``welcome`` of the match sends them."""
        self.rating_plan: Final = rating_plan
        """The rating rules of a queue match, fixed at its start (RAT-02, DEC-34); ``None``: a match
        that is not from the queue, which never changes a rating (DEC-06)."""
        self._settlement: Settlement | None = None
        self.validate_snapshots: Final = validate_snapshots
        """Decode and validate every snapshot frame (outside ``prod``: a leak trap, #155)."""
        self.bot: Final = bot
        self.bot_budget_s: Final = bot_budget_s
        self.bot_decisions = 0
        """Calls of ``decide`` that returned (a ``Glancer`` that does not think is not called)."""
        self.bot_commands = 0
        self.bot_overruns = 0
        """Decisions slower than ``bot_budget_s`` (counted only)."""
        self.bot_skipped = 0
        self.bot_share: Final = bot_share
        self._bot_earn_s: Final = (
            bot_share * (DECIDE_EVERY if bot is None else bot.decide_every) * self.dt
        )
        """What a due call adds to the account: the share of the time between two calls."""
        self._bot_account_s = BOT_BURST_S
        """Time the bot may still spend; a call with a negative account is skipped."""
        self.connect_timeout_s: Final = connect_timeout_s
        """A bot match is dropped when no player connects within this many seconds of its start;
        ``None``: never (#412)."""
        self.never_started = False
        """The loop ended because nobody connected in time (``connect_timeout_s``)."""
        self._bot_seat = (
            None
            if bot is None
            else Seat.build(
                self.match,
                bot.slot,
                bot.factory,
                seed=bot.seed,
                decide_every=bot.decide_every,
                decide=self._decide_bot,
                seq=1,
            )
        )
        """The driver of the bot (its ``seq`` counts from 1 like a client's)."""
        self._inbox: list[_Queued] = []
        self._last_seq: dict[int, int] = dict.fromkeys(PLAYERS, 0)
        self._outboxes: dict[int, Outbox] = {}
        self._resumed = asyncio.Event()
        self._resumed.set()
        self.private: Final = private
        self.reconnect_window_s: Final = reconnect_window_s
        self.pause_max_s: Final = pause_max_s
        self._stopped = False
        self._forfeit_timers: dict[int, asyncio.Task[None]] = {}
        self._technical_defeats: set[int] = set()
        """Players whose ``Forfeit`` was queued by the server after the reconnect window."""
        self._seen: set[int] = set()
        """Players who connected at least once."""
        self._pauses_used: set[int] = set()
        self._paused_by: int | None = None
        self._pause_ends = 0.0
        self._pause_timer: asyncio.Task[None] | None = None
        self.tutorial: Final = tutorial
        """The beats of a tutorial chapter (#806); ``None``: any other match."""
        self._shown = asyncio.Event()
        """Clear while a chapter is held before its first tick for its page (``show``)."""
        if tutorial is None:
            self._shown.set()
        self._first_attach: float | None = None
        self._admitted: dict[int, tuple[Admission, CommandFacts]] = {}
        """Commands of the tutorial player the director admitted, by ``seq``, until applied."""
        self._tutorial_sent: TutorialMsg | None = None
        self._goal_forfeit = False
        """The chapter's goal holds: the next step applies the scripted side's ``Forfeit``."""
        self._leaving = False
        """The chapter's player forfeited (left): no card pauses the match any more."""
        if tutorial is not None:
            tutorial.prepare(self.match)  # the chapter's CP progress at the start
            if tutorial.paused:
                self.pause()  # the first card waits before tick 1

    def __repr__(self) -> str:
        return f"MatchRunner({self.match_id!r}, map={self.map_id!r}, tick={self.match.tick})"

    @property
    def finished(self) -> bool:
        return self.match.finished

    def slot_of(self, account_id: int) -> int | None:
        """Player id (slot) of an account in this match, ``None`` if it does not play here."""
        return self.players.index(account_id) if account_id in self.players else None

    # Connections ---------------------------------------------------------------------------

    def attach(self, player: int, outbox: Outbox | None = None) -> Outbox:
        """Give ``player`` a new outbox (a new connection); the previous one is closed."""
        old = self._outboxes.get(player)
        if old is not None:
            old.close()
        box = outbox or Outbox()
        self._outboxes[player] = box
        self._seen.add(player)
        if self._first_attach is None:
            self._first_attach = self.clock.now()
        self._cancel_forfeit_timer(player)
        if self.finished:
            box.close()
        elif self.paused and self.tutorial is None:  # a chapter's pause is in ``tutorial_msg``
            box.put(self._paused_msg())
        return box

    def detach(self, player: int, outbox: Outbox) -> None:
        """Stop filling ``outbox`` if it is still the current one of ``player``."""
        if self._outboxes.get(player) is outbox:
            del self._outboxes[player]
            outbox.close()
            self._start_forfeit_timer(player)

    @property
    def connections(self) -> int:
        return len(self._outboxes)

    @property
    def outbox_backlog(self) -> int:
        """Longest unsent reliable queue of this match's connections."""
        return max((box.backlog for box in self._outboxes.values()), default=0)

    def last_seq(self, player: int) -> int:
        """Highest ``seq`` of ``player`` accepted so far (``welcome.last_seq``)."""
        return self._last_seq[player]

    def snapshot(self, player: int) -> SnapshotFrame:
        """The current full view of ``player`` (after ``welcome``)."""
        # nothing but ``Match.step`` changes the state: the view reuses the vision of the step
        frame = snapshot_frame(self.match.view(player, reuse=True))
        if self.validate_snapshots:
            frame.message()
        return frame

    def reach(self, player: int, group: str) -> ReachMsg:
        """Where the own group ``group`` (wire id) can go, on the state after the last tick
        (DEC-20, D5). Synchronous and outside the step, like ``snapshot``."""
        oid = opaque_from_wire(group)
        found = None if oid is None else self.match.reach(player, oid)
        return reach_msg(group, self.match.tick, found)

    def submit(self, player: int, seq: int, cmd: wire.Command) -> bool:
        """Queue a command for the next tick. ``False``: a repeated ``seq`` or a finished match.

        ``seq`` must grow: a ``seq`` not greater than the last accepted one is a duplicate
        (a resend after a reconnect) and is dropped without an ``ack``.
        """
        if self.finished or seq <= self._last_seq[player]:
            return False
        self._last_seq[player] = seq
        director = self.tutorial
        if director is not None and player == director.player and not self._admit(seq, cmd):
            return True
        self._inbox.append(_Queued(player, seq, cmd))
        return True

    # Tutorial ------------------------------------------------------------------------------

    def tutorial_msg(self, player: int) -> TutorialMsg | None:
        """The current beat of a chapter for its player (after ``welcome``); ``None``: not a
        chapter, or not its player."""
        director = self.tutorial
        return None if director is None or player != director.player else director.message()

    def show(self, player: int) -> None:
        """``player``'s page has the map on screen (``shown``): a chapter held for it may step.
        Every later call, and any other match, ignores it."""
        held = not self._shown.is_set()
        if held and self.tutorial is not None and player == self.tutorial.player:
            waited = 0.0 if self._first_attach is None else self.clock.now() - self._first_attach
            log.info("chapter page shown after %.1f s", waited, extra={"match_id": self.match_id})
            self._shown.set()

    def _admit(self, seq: int, cmd: wire.Command) -> bool:
        """A command of the chapter's player: ``False``, refused by the beat (answered here, at
        once, with ``INVALID_ARGUMENT``); ``True``, queued (an ``action`` card's pause ends)."""
        director = self.tutorial
        assert director is not None
        if isinstance(cmd, wire.ForfeitCmd):  # leaving is always allowed, also from a card
            self._leaving = True
            self._shown.set()
            self.resume()
            return True
        player = director.player
        resolved = self.match.resolve(player, command_from_wire(cmd))
        facts = facts_of(self.match.state, player, resolved)
        admission = None if facts is None else director.admit(facts)
        if admission is None or facts is None:
            box = self._outboxes.get(player)
            if box is not None:
                box.put(
                    AckMsg(
                        seq=seq,
                        applied_tick=self.match.tick + 1,
                        reject_code=RejectCode.INVALID_ARGUMENT.value,
                    )
                )
            return False
        self._admitted[seq] = (admission, facts)
        self._sync_tutorial()
        return True

    def _settle_tutorial(self, events: list[Event]) -> None:
        """After a step: the results of the admitted commands, then the beats, then the goal."""
        director = self.tutorial
        assert director is not None
        match, player = self.match, director.player
        for result in match.results:
            if result.player == player and result.seq in self._admitted:
                admission, facts = self._admitted.pop(result.seq)
                director.settle(admission, facts, accepted=isinstance(result.outcome, Ok))
        view = match.view(player, reuse=True)  # only ``step()`` changed the state
        director.observe(match.tick, events_msgs(events, player, match.match_key), view)
        if director.done and not match.finished and not self._goal_forfeit:
            self._goal_forfeit = True
            log.info("tutorial goal", extra={"match_id": self.match_id, "tick": match.tick})
        self._sync_tutorial()

    def _sync_tutorial(self) -> None:
        """Send the beat if it changed and follow the director's pause (a done chapter runs on:
        the ``Forfeit`` is applied by the next tick)."""
        director = self.tutorial
        assert director is not None
        msg = director.message()
        if msg != self._tutorial_sent:
            self._tutorial_sent = msg
            box = self._outboxes.get(director.player)
            if box is not None and not self.finished:
                box.put(msg)
        if director.paused and not director.done and not self._leaving and not self.finished:
            self.pause()
        else:
            self.resume()

    def _goal_commands(self) -> list[PlayerCommand]:
        """The scripted side's ``Forfeit`` once the chapter's goal holds."""
        seat = self._bot_seat
        if not self._goal_forfeit or seat is None:
            return []
        self._goal_forfeit = False
        seat.seq += 1
        return [PlayerCommand(seat.player, seat.seq - 1, Forfeit())]

    # Disconnects ---------------------------------------------------------------------------

    def connected(self, player: int) -> bool:
        return player in self._outboxes

    def _start_forfeit_timer(self, player: int) -> None:
        if self.finished or self._stopped or player in self._forfeit_timers:
            return
        if self.bot is not None and player == self.bot.slot:
            return
        self._forfeit_timers[player] = asyncio.create_task(
            self._forfeit_after_window(player), name=f"forfeit-{self.match_id}-{player}"
        )

    def _cancel_forfeit_timer(self, player: int) -> None:
        timer = self._forfeit_timers.pop(player, None)
        if timer is not None:
            timer.cancel()

    async def _forfeit_after_window(self, player: int) -> None:
        await self.clock.sleep(self.reconnect_window_s)
        del self._forfeit_timers[player]  # no await below: a reconnect cannot interleave
        self.technical_defeat(player)

    def technical_defeat(self, player: int) -> None:
        """Queue a ``Forfeit`` for ``player`` (reconnect window over); it ends a pause."""
        if self.finished:
            return
        log.info("technical defeat", extra={"match_id": self.match_id, "player": player})
        self._technical_defeats.add(player)
        self.submit(player, self._last_seq[player] + 1, wire.ForfeitCmd())
        self.resume()  # the Forfeit is applied by the next tick

    # Pause ---------------------------------------------------------------------------------

    @property
    def paused(self) -> bool:
        return not self._resumed.is_set()

    def pause(self) -> None:
        self._resumed.clear()

    def resume(self) -> None:
        """End a pause (also one of a player): the schedule starts anew."""
        if self._paused_by is not None:
            self._end_pause()
        self._resumed.set()

    def pause_available(self, player: int) -> bool:
        """``player`` may still pause (``welcome.pause_available``): a private match whose pause
        ``player`` has not used. A pause going on now, whoever's, does not count here. Never in a
        tutorial chapter (its pauses are its cards')."""
        return self.private and self.tutorial is None and player not in self._pauses_used

    def request_pause(self, player: int) -> bool:
        """A player's pause (DEC-05). ``False``: rated match, pause already used, or paused now."""
        if (
            not self.private
            or self.tutorial is not None
            or self.finished
            or self.paused
            or player in self._pauses_used
        ):
            return False
        self._pauses_used.add(player)
        self._paused_by = player
        self._pause_ends = self.clock.now() + self.pause_max_s
        self._pause_timer = asyncio.create_task(
            self._pause_expires(), name=f"pause-{self.match_id}"
        )
        self.pause()
        self._broadcast(self._paused_msg())
        return True

    def request_resume(self, player: int) -> bool:
        """End the pause early; only the player who paused may. ``False``: not their pause.

        In a tutorial chapter it is the Continue of a ``continue`` card (the director decides;
        ``False`` on any other beat, also during an ``action`` card)."""
        director = self.tutorial
        if director is not None:
            if player != director.player or self.finished or not director.continue_():
                return False
            self._sync_tutorial()
            return True
        if self._paused_by != player:
            return False
        self.resume()
        return True

    async def _pause_expires(self) -> None:
        await self.clock.sleep(self.pause_max_s)
        self._pause_timer = None
        self.resume()

    def _end_pause(self) -> None:
        timer, self._pause_timer = self._pause_timer, None
        if timer is not None:
            timer.cancel()
        self._paused_by = None
        self._resumed.set()
        self._broadcast(self._paused_msg())

    def _paused_msg(self) -> PausedMsg:
        if self._paused_by is None:
            return PausedMsg(paused=False, by=None, ends_in_s=None)
        left = max(self._pause_ends - self.clock.now(), 0.0)
        return PausedMsg(paused=True, by=self._paused_by, ends_in_s=math.ceil(left))

    def _broadcast(self, msg: ServerMsg) -> None:
        for box in self._outboxes.values():
            box.put(msg)

    # Tick loop -----------------------------------------------------------------------------

    async def run(self) -> None:
        """Step the match at ``tick_hz`` until it ends (AGENTS.md, section 5.2)."""
        dt = self.dt
        start, ticks = self.clock.now(), 0  # the k-th tick is due at start + k * dt
        run_started = start
        for player in PLAYERS:  # nobody connected yet: the window runs from the start
            if player not in self._outboxes:
                self._start_forfeit_timer(player)
        try:
            while not self.finished:
                if not self._shown.is_set():
                    await self._wait_shown(run_started)
                    start, ticks = self.clock.now(), 0
                if self.paused:
                    await self._wait_resumed(run_started)
                    start, ticks = self.clock.now(), 0
                now = self.clock.now()
                if self._nobody_came(now - run_started):
                    self.never_started = True
                    log.info("bot match never started", extra={"match_id": self.match_id})
                    break
                behind = now - (start + ticks * dt)
                if behind > MAX_BEHIND_TICKS * dt:
                    start, ticks = now, 0
                    self.resets += 1
                    # The players see the match freeze for about this long (#546); the alert of
                    # `LagWatch` comes up to 30 s later and only once per cooldown.
                    log.warning(
                        "tick schedule reset: the loop was %.0f ms late",
                        1000 * behind,
                        extra={"match_id": self.match_id, "tick": self.match.tick},
                    )
                while now + _EPS >= start + ticks * dt and not self.finished and not self.paused:
                    lag = max(self.clock.now() - (start + ticks * dt), 0.0)
                    self.steps += 1
                    self.lag_sum += lag
                    self.lag_max = max(self.lag_max, lag)
                    self.metrics.tick_lag_seconds.observe(lag)
                    began = time.perf_counter()
                    self.step()
                    self.metrics.step_seconds.observe(time.perf_counter() - began)
                    ticks += 1
                if not self.finished:
                    await self.clock.sleep(start + ticks * dt - self.clock.now() - _EPS)
        finally:
            self._stopped = True
            for timer in (*self._forfeit_timers.values(), self._pause_timer):
                if timer is not None:
                    timer.cancel()
            self._close_replay()
            for box in self._outboxes.values():
                box.close()

    async def _wait_shown(self, run_started: float) -> None:
        """Hold a chapter until ``show`` (or leaving), ``SHOW_TIMEOUT_S`` after its player first
        connected, or the connect timeout while nobody has, which the loop then checks."""
        while not self._shown.is_set():
            now = self.clock.now()
            if self._nobody_came(now - run_started):
                return
            if self._first_attach is not None and now - self._first_attach >= SHOW_TIMEOUT_S:
                log.warning("chapter started unseen", extra={"match_id": self.match_id})
                self._shown.set()
                return
            await self._wait(self._shown, _HOLD_POLL_S)

    async def _wait(self, event: asyncio.Event, seconds: float) -> None:
        """Wait for ``event``, at most ``seconds`` of the match clock."""
        waiting = asyncio.ensure_future(event.wait())
        timer = asyncio.ensure_future(self.clock.sleep(seconds))
        try:
            await asyncio.wait((waiting, timer), return_when=asyncio.FIRST_COMPLETED)
        finally:
            waiting.cancel()
            timer.cancel()

    async def _wait_resumed(self, run_started: float) -> None:
        """Wait for ``resume()``; while a bot match nobody connected to is paused (a chapter's
        first card), at most until its connect timeout, which the loop then checks."""
        left = None
        if self.bot is not None and self.connect_timeout_s is not None and not self._seen:
            left = run_started + self.connect_timeout_s - self.clock.now()
        if left is None:
            await self._resumed.wait()
            return
        await self._wait(self._resumed, left)

    def _nobody_came(self, waited_s: float) -> bool:
        """A bot match that no player connected to within ``connect_timeout_s`` of its start."""
        return (
            self.bot is not None
            and self.connect_timeout_s is not None
            and not self._seen
            and waited_s >= self.connect_timeout_s
        )

    def step(self) -> None:
        """One tick, synchronously: commands, ``Match.step``, messages for every connection."""
        match = self.match
        commands = [
            PlayerCommand(q.player, q.seq, match.resolve(q.player, command_from_wire(q.cmd)))
            for q in self._inbox
        ]
        commands.extend(self._bot_commands())
        commands.extend(self._goal_commands())
        self._inbox = []
        self._record_start()
        events = match.step(commands)
        self.tally.read(events)
        self._record(commands)
        outcome = match.outcome
        disconnect = outcome is not None and (
            outcome.winner is not None and 1 - outcome.winner in self._technical_defeats
        )
        for player, box in self._outboxes.items():
            for result in match.results:
                if result.player == player:
                    box.put(ack_msg(result))
            for msg in events_msgs(events, player, match.match_key):
                box.put(msg)
            snapshot = self.snapshot(player)
            if outcome is None:
                box.put_snapshot(snapshot)
            else:  # the final view goes before match_end, then the connection is done
                box.put(snapshot)
                vp = [match.state.players[p].vp for p in PLAYERS]
                notice = self.end_notice(player)
                box.put(
                    match_end_msg(
                        outcome,
                        match.tick,
                        vp,
                        disconnect=disconnect,
                        rating=notice.rating,
                        unrated_reason=notice.unrated_reason,
                        calibration=notice.calibration,
                        stats=self.tally.totals(player),
                    )
                )
                box.close()
        if self.tutorial is not None:  # after the acks and events of the tick it reads
            self._settle_tutorial(events)

    def intro_notice(self, player: int) -> Notice:
        """What ``player`` is told about the rating before the match (``welcome``)."""
        return intro_notice(self.rating_plan, player)

    def end_notice(self, player: int) -> Notice:
        """What ``player`` is told about the rating after the match (``match_end``).

        Pure arithmetic on the plan made at the start (``gow_server.ladder.settle``), so the tick
        stays free of I/O. The database write in ``gow_server.lifecycle`` settles the same way in
        its transaction. Computed once, at the end of the match.
        """
        plan, outcome, reason = self.rating_plan, self.match.outcome, self.end_reason()
        if plan is None or outcome is None or reason is None:
            return CASUAL_NOTICE
        if self._settlement is None:
            self._settlement = settle(plan, outcome.winner, reason, self.match.tick)
        return end_notice(plan, self._settlement, player)

    def end_reason(self) -> str | None:
        """Why the match ended, as stored in ``matches.end_reason``; ``None``: still running.

        The ``EndReason`` value, except for technical defeats (DEC-05): ``no_show`` when a
        defeated player never connected, ``disconnect`` when they left.
        """
        outcome = self.match.outcome
        if outcome is None:
            return None
        if outcome.winner is None:  # a draw: a technical defeat only if both sides had one
            defeated = self._technical_defeats
            counts = len(defeated) == len(PLAYERS)
        else:
            defeated = {1 - outcome.winner} & self._technical_defeats
            counts = bool(defeated)
        if not counts:
            return outcome.reason.value
        return "disconnect" if defeated & self._seen else "no_show"

    def _bot_commands(self) -> list[PlayerCommand]:
        """Commands of the bot for this tick (``Seat``: every ``DECIDE_EVERY`` ticks); a call is
        skipped while the bot has spent more than its ``bot_share`` of the time (module
        docstring)."""
        seat = self._bot_seat
        if seat is None or not seat.due():
            return []
        self._bot_account_s = min(BOT_BURST_S, self._bot_account_s + self._bot_earn_s)
        if self._bot_account_s < 0:
            self.bot_skipped += 1
            self.metrics.bot_skipped += 1
            return []
        try:
            out = seat.commands()
        except Exception:  # a broken bot must not end the human's match
            log.exception("bot failed", extra={"match_id": self.match_id, "tick": seat.match.tick})
            return []
        self.bot_commands += len(out)
        return out

    def _decide_bot(self, controller: Controller, view: PlayerView, tick: int) -> list[Command]:
        """``decide`` of the bot, timed (the decision's time, not the projection's): counted
        against ``bot_budget_s`` and charged to the account of ``bot_share``."""
        started = time.perf_counter()
        decided = controller.decide(view, tick)
        spent = time.perf_counter() - started
        if spent > self.bot_budget_s:
            self.bot_overruns += 1
            self.metrics.bot_overruns += 1
        self._bot_account_s -= min(spent, BOT_BURST_S)
        self.bot_decisions += 1
        return decided

    # Replay log ----------------------------------------------------------------------------

    def _record_start(self) -> None:
        if self.replay is not None and self.match.tick == 0:
            self._replay_call(self.replay.begin, self.match)

    def _record(self, commands: list[PlayerCommand]) -> None:
        if self.replay is not None:
            self._replay_call(self.replay.record, self.match, commands)

    def _close_replay(self) -> None:
        """Write the ``final`` record of a finished match; any other end leaves a cut log."""
        replay, self.replay = self.replay, None
        if replay is None:
            return
        try:
            if self.finished:
                replay.close()
                self.replay_complete = True
            else:
                replay.abort()
        except OSError:
            log.exception("replay log not closed", extra={"match_id": self.match_id})

    def _replay_call[**P](self, call: Callable[P, None], *args: P.args, **kwargs: P.kwargs) -> None:
        try:
            call(*args, **kwargs)
        except OSError:
            log.exception("replay log failed, match goes on", extra={"match_id": self.match_id})
            replay, self.replay = self.replay, None
            if replay is not None:
                replay.abort()


class ManagerDrainingError(RuntimeError):
    """The server is being drained for a deploy and starts no new matches."""


class ServerFullError(RuntimeError):
    """The cap on running matches (``kind`` ``matches_full``) or on running bot matches
    (``bot_matches_full``) is reached: the HTTP layer answers 503 (#412)."""

    def __init__(self, kind: str) -> None:
        super().__init__(f"server is full ({kind})")
        self.kind = kind


class MatchManager:
    """All matches of the process: a registry with strong references to their tasks.

    A match that raises is logged with its id and removed; the other matches go on. ``drain()``
    (before a deploy, ``deploy/deploy.sh``) stops new matches; ``active`` tells when the running
    ones are over.
    """

    def __init__(
        self,
        clock: Clock,
        new_id: Callable[[], str] | None = None,
        replays: "ReplayService | None" = None,
        *,
        reconnect_window_s: float = DEFAULT_WINDOW_S,
        pause_max_s: float = DEFAULT_WINDOW_S,
        bot_budget_s: float = BOT_BUDGET_S,
        bot_share: float = BOT_SHARE,
        alerter: Alerter | None = None,
        validate_snapshots: bool = False,
        max_matches: int | None = None,
        max_bot_matches: int | None = None,
        bot_connect_timeout_s: float | None = None,
    ) -> None:
        self.clock = clock
        self.metrics = ServerMetrics()
        self.alerter = alerter or Alerter()
        self._bot_budget_s = bot_budget_s
        self._bot_share = bot_share
        self._validate_snapshots = validate_snapshots
        self._reconnect_window_s = reconnect_window_s
        self._pause_max_s = pause_max_s
        self._replays = replays
        self._max_matches = max_matches
        self._max_bot_matches = max_bot_matches
        self._bot_connect_timeout_s = bot_connect_timeout_s
        self._new_id = new_id or (lambda: secrets.token_urlsafe(12))
        self._runners: dict[str, MatchRunner] = {}
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self.draining = False
        self.on_end: Callable[[MatchRunner, str | None], None] | None = None
        """Called when a match task is over, with ``None`` (finished), ``crashed`` or
        ``cancelled``: the lifecycle (``gow_server.lifecycle``) saves the result there."""

    @property
    def active(self) -> int:
        return len(self._tasks)

    @property
    def bot_active(self) -> int:
        """Running matches against a bot."""
        return sum(1 for runner in self._runners.values() if runner.bot is not None)

    def check_capacity(self, bot: bool) -> None:
        """Raise ``ServerFullError`` if no match (or, for ``bot``, no bot match) may start (#412).

        The caps are ``max_matches`` for all running matches and the lower ``max_bot_matches`` for
        those against a bot; ``None``: no cap. A refusal is counted, logged and alerted (the alert
        has the usual cooldown); the HTTP layer turns it into 503.
        """
        if self._max_matches is not None and self.active >= self._max_matches:
            kind = "matches_full"
            self.metrics.matches_refused_full += 1
        elif bot and self._max_bot_matches is not None and self.bot_active >= self._max_bot_matches:
            kind = "bot_matches_full"
            self.metrics.matches_refused_bot_full += 1
        else:
            return
        extra = {"cap": kind, "active": self.active, "bot_active": self.bot_active}
        log.warning("match refused: server full", extra=extra)
        self.alerter.alert(kind, f"match refused: {kind.replace('_', ' ')}", key=kind, **extra)
        raise ServerFullError(kind)

    @property
    def connections(self) -> int:
        return sum(runner.connections for runner in self._runners.values())

    @property
    def outbox_backlog_max(self) -> int:
        return max((runner.outbox_backlog for runner in self._runners.values()), default=0)

    def runners(self) -> list[MatchRunner]:
        return list(self._runners.values())

    def get(self, match_id: str) -> MatchRunner | None:
        return self._runners.get(match_id)

    def create(
        self,
        map_id: str,
        mapdef: MapDef,
        rules: Ruleset,
        players: tuple[int, int],
        match_id: str | None = None,
        *,
        private: bool = False,
        bot: BotSeat | None = None,
        rating_plan: RatingPlan | None = None,
        colours: tuple[PlayerColour, PlayerColour] = DEFAULT_PAIR,
        tutorial: TutorialDirector | None = None,
    ) -> MatchRunner:
        """Create a match and start its loop. Raises ``ManagerDrainingError`` while draining and
        ``ServerFullError`` at the caps (``check_capacity``, #412).

        ``match_id`` is ``str(matches.id)`` for a match with a database row: the replay files and
        ``GET /api/replays/{id}`` are named by it (``gow_server.replays``). ``private``: lobby,
        invite and bot matches, where each player may pause once (DEC-05); queue matches are rated.
        ``bot``: the slot a bot plays (SRV-06); that entry of ``players`` is ``BOT_ACCOUNT``.
        ``rating_plan``: the rating rules of a queue match (RAT-02, DEC-34), for ``welcome`` and
        ``match_end``. ``colours``: the colours of the players by player id (DEC-49), resolved
        by ``MatchLifecycle.start``. ``tutorial``: the director of a tutorial chapter (#806),
        whose match keeps no replay.
        """
        if self.draining:
            raise ManagerDrainingError("the server is draining for a deploy")
        self.check_capacity(bot is not None)
        match_id = match_id or self._new_id()
        keep = self._replays is not None and tutorial is None
        replay = self._replays.writer(match_id) if keep and self._replays is not None else None
        runner = MatchRunner(
            match_id,
            map_id,
            mapdef,
            rules,
            players,
            self.clock,
            replay=replay,
            private=private,
            reconnect_window_s=self._reconnect_window_s,
            pause_max_s=self._pause_max_s,
            bot=bot,
            bot_budget_s=self._bot_budget_s,
            bot_share=self._bot_share,
            rating_plan=rating_plan,
            validate_snapshots=self._validate_snapshots,
            connect_timeout_s=self._bot_connect_timeout_s if bot is not None else None,
            colours=colours,
            tutorial=tutorial,
        )
        self.start(runner)
        return runner

    def start(self, runner: MatchRunner) -> asyncio.Task[None]:
        """Run ``runner`` as a task of this manager (``create`` uses it; tests too)."""
        if runner.match_id in self._runners:
            raise ValueError(f"match {runner.match_id} already exists")
        runner.metrics = self.metrics
        self.metrics.matches_started += 1
        task = asyncio.create_task(runner.run(), name=f"match-{runner.match_id}")
        self._runners[runner.match_id] = runner
        self._tasks[runner.match_id] = task
        task.add_done_callback(lambda t: self._done(runner, t))
        log.info("match started", extra={"match_id": runner.match_id, "map": runner.map_id})
        return task

    def _done(self, runner: MatchRunner, task: asyncio.Task[None]) -> None:
        self._runners.pop(runner.match_id, None)
        self._tasks.pop(runner.match_id, None)
        extra: dict[str, object] = {
            "match_id": runner.match_id,
            "tick": runner.match.tick,
            "lag_mean_ms": round(1000 * runner.lag_sum / max(runner.steps, 1), 2),
            "lag_max_ms": round(1000 * runner.lag_max, 2),
            "resets": runner.resets,
        }
        if runner.bot is not None:
            extra |= {
                "bot_decisions": runner.bot_decisions,
                "bot_overruns": runner.bot_overruns,
                "bot_skipped": runner.bot_skipped,
            }
        failure: str | None = None
        if task.cancelled():
            failure = "cancelled"
            log.info("match cancelled", extra=extra)
        elif (exc := task.exception()) is not None:
            failure = "crashed"
            self.metrics.matches_crashed += 1
            log.error("match crashed", exc_info=exc, extra=extra)
            self.alerter.alert(
                "match_crashed",
                f"match {runner.match_id} crashed: {type(exc).__name__}",
                key=runner.match_id,
                match_id=runner.match_id,
                tick=runner.match.tick,
            )
        elif runner.never_started:
            failure = "never_started"
            self.metrics.matches_never_started += 1
            if self._replays is not None:  # no replay of a match nobody played
                self._replays.discard_log(runner.match_id)
            log.info("match never started", extra=extra)
        else:
            self.metrics.matches_finished += 1
            if self._replays is not None and runner.replay_complete:
                self._replays.schedule(runner.match_id)
            outcome = runner.match.outcome
            assert outcome is not None
            log.info(
                "match finished",
                extra={**extra, "winner": outcome.winner, "reason": outcome.reason.value},
            )
        if self.on_end is not None:
            try:
                self.on_end(runner, failure)
            except Exception:
                log.exception("match end hook failed", extra={"match_id": runner.match_id})

    def drain(self) -> None:
        self.draining = True

    def undrain(self) -> None:
        self.draining = False

    async def shutdown(self) -> None:
        """Cancel every running match (server stop) and wait for the tasks."""
        tasks = list(self._tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
