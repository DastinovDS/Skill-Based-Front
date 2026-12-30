"""Every tutorial chapter played on the real runner by its scripted opponent and a scripted
student (#806, ``docs/design/tutorial.md``, section 4).

Chapters I to V (#1092) are checked by the moments their tables give in words; the ticks of the
Advanced chapters are the "Verified" lines of section 4 (AGENTS.md, 0.4). The runner is stepped
by hand (``MatchRunner.step``, no loop): the student acts between two steps, as a client between
two ticks, and a pause stops the stepping (the loop itself: ``test_tutorial.py``).

At every beat the student first sends every command it can think of that the beat of the
document does not allow: each must be refused at once with ``INVALID_ARGUMENT``, leave the state
as it was and never reach the simulation. Then it gives the commands the beat asks for.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final

import pytest

from gow_protocol import commands as wire
from gow_protocol.convert import opaque_to_wire
from gow_protocol.messages import AckMsg, EndReason, EventMsg, MatchEndMsg, TutorialMsg
from gow_protocol.tutorial import chapter_paths, load_chapter
from gow_server.clock import ManualClock
from gow_server.matches import BOT_ACCOUNT, MatchRunner
from gow_server.tutorial import TutorialDirector, chapter_rules
from gow_server.tutorialmatch import opponent_seat
from gow_sim.maps import load_map
from gow_sim.ruleset import Stance, load_ruleset
from gow_sim.state import AtNode, Detail
from gow_sim.view import GroupView, PlayerView

ROOT: Final = Path(__file__).parents[3]
RULES: Final = load_ruleset(ROOT / "rulesets" / "mvp-7.toml")
CHAPTERS: Final = {c.id: c for c in map(load_chapter, chapter_paths(ROOT / "tutorial/chapters"))}

type Label = tuple[object, ...]
"""A command as the document's tables name it: ``("move", from, to, planned)``,
``("cancel_order", from)``, ``("build_factory", node)``, ``("recruit", node)``,
``("set_stance", stance)``, ``("fortify_road", node, toward)``,
``("group_move", frozenset(froms), to, planned)``, ``("set_rally_point", node, to)``."""

type Allowed = Callable[[Label], bool]


def none(label: Label) -> bool:
    del label
    return False


def only(*labels: Label) -> Allowed:
    return lambda label: label in labels


def stance(label: Label) -> bool:
    """The stance, open at every beat after chapter III (review 5, P10)."""
    return label[0] == "set_stance"


@dataclass
class Play:
    """One chapter on a hand-stepped runner, and what its player received."""

    chapter_id: str
    allowed: dict[str, Allowed]
    """The document's ``allow`` of each beat (section 4), for the probes."""
    free: Allowed = none
    """What the chapter allows at every beat besides (the stance after chapter III)."""
    runner: MatchRunner = field(init=False)
    beats: list[tuple[int, str | None]] = field(default_factory=list[tuple[int, str | None]])
    """``(tick, beat)`` of every beat change the player was told about."""
    acks: dict[int, list[AckMsg]] = field(default_factory=dict[int, list[AckMsg]])
    events: list[EventMsg] = field(default_factory=list[EventMsg])
    end: MatchEndMsg | None = None
    refused: set[int] = field(default_factory=set[int])
    probed: set[str | None] = field(default_factory=set[str | None])
    seq: int = 0
    notes: dict[str, int] = field(default_factory=dict[str, int])

    def __post_init__(self) -> None:
        chapter = CHAPTERS[self.chapter_id]
        mapdef = load_map(ROOT / "maps" / "tutorial" / f"{chapter.map}.json")
        self.mapdef = mapdef
        self.ids = {node.name: node.id for node in mapdef.nodes}
        self.names = {node.id: node.name for node in mapdef.nodes}
        self.director = TutorialDirector(chapter, mapdef)
        self.runner = MatchRunner(
            "t",
            chapter.map,
            mapdef,
            chapter_rules(RULES, chapter),
            (7, BOT_ACCOUNT),
            ManualClock(),
            bot=opponent_seat(chapter, mapdef),
            tutorial=self.director,
        )
        self.box = self.runner.attach(0)
        tutorial = self.runner.tutorial_msg(0)
        assert tutorial is not None
        self.box.put(tutorial)
        self._drain()

    # What the player sees ----------------------------------------------------------------

    @property
    def tick(self) -> int:
        return self.runner.match.tick

    @property
    def beat(self) -> str | None:
        return self.beats[-1][1] if self.beats else None

    def view(self) -> PlayerView:
        return self.runner.match.view(0)

    def groups(self, node: str | None = None) -> list[GroupView]:
        out = list(self.view().groups)
        if node is None:
            return out
        return [
            g for g in out if isinstance(g.location, AtNode) and g.location.node == self.ids[node]
        ]

    def size(self, node: str) -> tuple[int, int]:
        (group,) = self.groups(node)
        return group.units, group.charged

    def gid(self, node: str) -> str:
        (group,) = self.groups(node)
        return opaque_to_wire(group.id)

    def seen(self, what: str, tick: int | None = None, **data: object) -> list[EventMsg]:
        return [
            e
            for e in self.events
            if e.kind == what
            and (tick is None or e.tick == tick)
            and all(e.data.get(k) == v for k, v in data.items())
        ]

    # Acting ------------------------------------------------------------------------------

    def send(self, cmd: wire.Command) -> AckMsg | None:
        """Submit ``cmd``; the immediate ``ack`` of a refused one, else ``None``."""
        self.seq += 1
        assert self.runner.submit(0, self.seq, cmd)
        self._drain()
        got = self.acks.get(self.seq, [])
        return got[0] if got else None

    def order(self, cmd: wire.Command) -> None:
        """A command the beat allows: admitted, so no immediate answer."""
        refused = self.send(cmd)
        assert refused is None, (self.tick, self.beat, cmd, refused)

    def deny(self, cmd: wire.Command) -> None:
        before = self.runner.match.state_hash()
        ack = self.send(cmd)
        assert ack is not None, (self.tick, self.beat, cmd)
        assert ack.reject_code == "INVALID_ARGUMENT" and ack.applied_tick == self.tick + 1
        assert self.runner.match.state_hash() == before
        self.refused.add(self.seq)

    def resume(self) -> None:
        assert self.runner.request_resume(0), (self.tick, self.beat)
        self._drain()

    def move(self, origin: str, dest: str, *, bonus: int = 0) -> None:
        self.order(
            wire.MoveCmd(
                group=self.gid(origin), dest=self.ids[dest], planned=bonus > 0, bonus=bonus
            )
        )

    def _drain(self) -> None:
        while (msg := self.box.get_nowait()) is not None:
            match msg:
                case AckMsg():
                    self.acks.setdefault(msg.seq, []).append(msg)
                case TutorialMsg():
                    if not self.beats or self.beats[-1][1] != msg.beat:
                        self.beats.append((self.tick, msg.beat))
                        # the client shows the card once its map has drawn this tick (#1047)
                        assert msg.tick == self.tick, (msg, self.tick)
                case EventMsg():
                    self.events.append(msg)
                case MatchEndMsg():
                    self.end = msg
                case _:
                    pass

    # Probes ------------------------------------------------------------------------------

    def label(self, cmd: wire.Command) -> Label | None:
        view = self.view()
        where = {
            opaque_to_wire(g.id): (
                self.names[g.location.node] if isinstance(g.location, AtNode) else None
            )
            for g in view.groups
        }
        names = self.names
        match cmd:
            case wire.MoveCmd(group=g, dest=d, planned=p):
                return ("move", where.get(g), names[d], p)
            case wire.CancelOrderCmd(group=g):
                return ("cancel_order", where.get(g))
            case (
                wire.BuildFactoryCmd(node=n)
                | wire.BuildBarracksCmd(node=n)
                | wire.RecruitCmd(node=n)
            ):
                return (cmd.type, names[n])
            case wire.SetStanceCmd(stance=s):
                return ("set_stance", s)
            case wire.FortifyRoadCmd(node=n, edge=e):
                return ("fortify_road", names[n], names[self.mapdef.edges[e].other(n)])
            case wire.GroupMoveCmd(groups=gs, dest=d, planned=p):
                return ("group_move", frozenset(where.get(g) for g in gs), names[d], p)
            case wire.SetRallyPointCmd(node=n, target=t):
                return ("set_rally_point", names[n], None if t is None else names[t])
            case _:
                return None

    def probes(self) -> list[wire.Command]:
        view = self.view()
        own = [n.id for n in view.nodes if n.owner == 0]
        groups = [opaque_to_wire(g.id) for g in view.groups]
        nodes = [n.id for n in self.mapdef.nodes]
        out: list[wire.Command] = []
        for g in groups:
            for d in nodes:
                out.append(wire.MoveCmd(group=g, dest=d, planned=False))
                out.append(wire.MoveCmd(group=g, dest=d, planned=True, bonus=1))
            out += [
                wire.CancelOrderCmd(group=g),
                wire.SplitCmd(group=g, n=1),
                wire.ReleasePlanCmd(group=g),
            ]
        for n in own:
            out += [
                wire.BuildFactoryCmd(node=n),
                wire.BuildBarracksCmd(node=n),
                wire.RecruitCmd(node=n),
                wire.CancelRecruitCmd(node=n),
            ]
            out += [wire.FortifyRoadCmd(node=n, edge=e) for e in self.mapdef.incident[n]]
            out += [wire.SetRallyPointCmd(node=n, target=t) for t in own if t != n]
        out += [wire.SetStanceCmd(stance=s) for s in Stance]
        out.append(wire.SetLeafShiftCmd(shift=1))
        if len(groups) >= 2:
            out += [
                wire.GroupMoveCmd(groups=tuple(groups[:2]), dest=d, planned=False) for d in nodes
            ]
            out.append(wire.MergeCmd(groups=tuple(groups[:2])))
        return out

    def probe(self) -> None:
        """Every command the current beat of the document does not allow is refused."""
        allowed = self.allowed.get(self.beat or "", none)
        for cmd in self.probes():
            label = self.label(cmd)
            if label is not None and (allowed(label) or self.free(label)):
                continue
            self.deny(cmd)

    # Playing -----------------------------------------------------------------------------

    def play(self, student: Callable[["Play"], None], limit: int = 1500) -> None:
        """Step until the match ends. Between two steps: the probes of a new beat, then the
        student, again while it moves the chapter on without a tick (a Continue that begins
        the next card)."""
        while self.end is None:
            while True:
                if self.beat not in self.probed:
                    self.probed.add(self.beat)
                    self.probe()
                before = (self.beat, self.runner.paused)
                student(self)
                if not self.runner.paused or (self.beat, self.runner.paused) == before:
                    break
            assert not self.runner.paused, f"stuck at beat {self.beat}, tick {self.tick}"
            assert self.tick < limit, "no end"
            self.runner.step()
            self._drain()
        for seq in self.refused:  # a refused command never reached the simulation
            assert len(self.acks[seq]) == 1

    def once(self, key: str) -> bool:
        """``True`` the first time ``key`` is asked for."""
        if key in self.notes:
            return False
        self.notes[key] = self.tick
        return True


def continues(p: Play, *beats: str) -> None:
    """Continue every ``continue`` card of ``beats`` at once."""
    if p.runner.paused and p.beat in beats:
        p.resume()


# Chapters I to V (#1092) ---------------------------------------------------------------------
#
# The tables of section 4 give the moment of every card in words; so do these tests. A tick is
# compared only with the tick of the event the card waits for.

MAIN: Final = ("units", "economy", "building", "attack", "defence")

ALLOWED: Final[dict[str, dict[str, Allowed]]] = {
    "units": {
        "1": only(("move", "Highhold", "Ashford", False)),
        "4": lambda lb: lb == ("move", "Ashford", "Elmstead", False) or lb[0] == "cancel_order",
        "7": only(("move", "Elmstead", "Fordham", False)),
    },
    "economy": {"6": only(("move", "Millbrook", "Coldwell", False))},
    "building": {
        "1": only(("build_barracks", "Fernhill")),
        "3": only(("recruit", "Fernhill")),
        "5": only(("build_factory", "Millbrook")),
        "7": stance,  # every stance (review 6: War is not locked)
    },
    "attack": {
        "1": only(("move", "Fernhold", "Ashwood", False)),
        "7": only(("move", "Fernhold", "Ashwood", True)),
        "11": lambda lb: lb[:3] == ("move", "Ashwood", "Stormcrown"),
    },
    "defence": {
        "4": only(("fortify_road", "Flatford", "Eastfield")),
        "5": only(("move", "Millbrook", "Flatford", False)),
    },
}


def fort_road(p: Play) -> int:
    flatford, eastfield = p.ids["Flatford"], p.ids["Eastfield"]
    return next(
        e for e in p.mapdef.incident[flatford] if p.mapdef.edges[e].other(flatford) == eastfield
    )


ORDERS: Final[dict[str, dict[str, Callable[[Play], None]]]] = {
    "units": {
        "1": lambda p: p.move("Highhold", "Ashford"),
        "4": lambda p: p.move("Ashford", "Elmstead"),
        "7": lambda p: p.move("Elmstead", "Fordham"),
    },
    "economy": {"6": lambda p: p.move("Millbrook", "Coldwell")},
    "building": {
        "1": lambda p: p.order(wire.BuildBarracksCmd(node=p.ids["Fernhill"])),
        "3": lambda p: p.order(wire.RecruitCmd(node=p.ids["Fernhill"])),
        "5": lambda p: p.order(wire.BuildFactoryCmd(node=p.ids["Millbrook"])),
        "7": lambda p: p.order(wire.SetStanceCmd(stance=Stance.ECONOMY)),
    },
    "attack": {
        "1": lambda p: p.move("Fernhold", "Ashwood"),
        "7": lambda p: p.move("Fernhold", "Ashwood", bonus=3),
        "11": lambda p: p.move("Ashwood", "Stormcrown"),
    },
    "defence": {
        "4": lambda p: p.order(
            wire.FortifyRoadCmd(node=p.ids["Flatford"], edge=fort_road(p)),
        ),
        "5": lambda p: p.move("Millbrook", "Flatford"),
    },
}
"""What a player does who follows the cards."""


@dataclass
class Told:
    """A chapter played by its cards: the ticks each text was on screen, and what the player saw."""

    play: Play
    shown: dict[str, list[int]] = field(default_factory=dict[str, list[int]])
    """The ticks the text of a beat showed at; a stop has one."""
    seen: dict[str, PlayerView] = field(default_factory=dict[str, PlayerView])
    """The view when a beat began."""

    def begins(self, beat: str) -> int:
        return self.shown[beat][0]

    def ends(self, beat: str) -> int:
        return self.shown[beat][-1]

    def group(self, beat: str, node: str) -> GroupView:
        at = self.play.ids[node]
        (group,) = [
            g
            for g in self.seen[beat].groups
            if isinstance(g.location, AtNode) and g.location.node == at
        ]
        return group

    def first(self, what: str, node: str | None = None, **data: object) -> EventMsg:
        at = None if node is None else self.play.ids[node]
        return next(
            e for e in self.play.seen(what, None, **data) if at is None or e.data["node"] == at
        )


def tell(chapter_id: str, **orders: Callable[[Play], None]) -> Told:
    """Plays ``chapter_id`` by its cards; ``orders`` replace those of a beat (``b7=...``)."""
    acts = ORDERS[chapter_id] | {name[1:]: act for name, act in orders.items()}
    beats = {b.id: b for b in CHAPTERS[chapter_id].beats}

    def student(p: Play) -> None:
        msg = p.director.message()
        beat = p.beat
        if beat is None:
            return
        told.seen.setdefault(beat, p.view())
        runs = beats[beat].until is not None or beats[beat].lasts is not None
        if (p.runner.paused or runs) and not msg.ended:
            ticks = told.shown.setdefault(beat, [])
            if p.tick not in ticks:
                ticks.append(p.tick)
        if not p.runner.paused:
            return
        if beat in acts:
            acts[beat](p)
        else:
            p.resume()

    free = stance if chapter_id in ("attack", "defence") else none
    told = Told(Play(chapter_id, ALLOWED[chapter_id], free=free))
    told.play.play(student)
    return told


@pytest.mark.parametrize("chapter_id", MAIN)
def test_the_cards_come_in_the_order_of_the_table_and_the_chapter_is_won(chapter_id: str) -> None:
    told = tell(chapter_id)
    server = [b.id for b in CHAPTERS[chapter_id].beats if not b.client_only]
    assert [beat for _, beat in told.play.beats if beat is not None] == server
    assert set(told.shown) == set(server)  # every text was on screen
    end = told.play.end
    assert end is not None and end.winner == 0
    assert not told.play.director.by_clock


@pytest.mark.parametrize("chapter_id", MAIN)
def test_no_text_while_the_own_army_walks(chapter_id: str) -> None:
    """One exception, IV.6: the beaten group is on its way back while the card says to wait."""
    beats = {b.id: b for b in CHAPTERS[chapter_id].beats}
    walked: set[str] = set()

    def look(p: Play) -> None:
        beat = p.beat
        if beat is None or p.runner.paused or p.director.message().ended:
            return
        state = p.runner.match.state
        if beats[beat].pause is None and any(
            g.owner == 0 and g.fight is None and not isinstance(g.location, AtNode)
            for g in state.groups.values()
        ):
            walked.add(beat)

    def walk(act: Callable[[Play], None] | None) -> Callable[[Play], None]:
        return lambda p: act(p) if act is not None else p.resume()

    p = Play(chapter_id, {})
    p.probed.update((None, *beats))  # the refusals are looked at in `tell`

    def student(p: Play) -> None:
        look(p)
        if p.runner.paused and p.beat is not None:
            walk(ORDERS[chapter_id].get(p.beat))(p)

    p.play(student)
    assert walked == ({"6"} if chapter_id == "attack" else set())


# I. Units and movement


def test_units_the_cards_after_a_capture_wait_for_its_picture() -> None:
    told = tell("units")
    for beat, node, charged in (("3", "Ashford", 2), ("5", "Elmstead", 1), ("8", "Fordham", 0)):
        taken = told.first("node_captured", node, player=0)
        assert told.begins(beat) > taken.tick
        # "Taking a place costs one charge": the helmet of three units shows one fewer each time.
        group = told.group(beat, node)
        assert (group.units, group.charged) == (3, charged)
    assert told.begins("4") == told.ends("3")
    assert told.begins("5") == told.begins("6") == told.begins("7")


def test_units_what_the_ground_lets_you_see() -> None:
    told = tell("units")
    p = told.play

    def detail(beat: str, node: str) -> Detail:
        return told.seen[beat].nodes[p.ids[node]].detail

    # I.6, from the forest of Elmstead: a range in Kestrel, only a presence in Brackenfold.
    assert detail("6", "Kestrel") is Detail.RANGE
    assert detail("6", "Brackenfold") is Detail.PRESENCE
    # I.8, from the plains of Fordham: the exact number.
    assert detail("8", "Kestrel") is Detail.EXACT


def test_units_with_the_offered_cancel() -> None:
    """I.4: X on the way turns the group back; the card waits, and the order is given again."""
    cps: list[int] = []

    def student(p: Play) -> None:
        cps.append(p.view().me.cp)
        order = p.seen("group_arrived", back=True)
        if p.runner.paused and p.beat is not None:
            act = ORDERS["units"].get(p.beat)
            if act is None:
                p.resume()
            else:
                act(p)
                p.notes.setdefault(p.beat, p.tick)
        elif p.beat == "4" and p.tick == p.notes["4"] + 20 and p.once("cancel"):
            group = opaque_to_wire(p.groups()[0].id)
            p.order(wire.CancelOrderCmd(group=group))
            p.deny(wire.CancelOrderCmd(group=group))  # max 1
        elif p.beat == "4" and order and p.groups("Ashford") and p.once("again"):
            p.move("Ashford", "Elmstead")

    p = Play("units", ALLOWED["units"])
    p.play(student)
    assert "again" in p.notes
    assert [beat for _, beat in p.beats] == ["1", "3", "4", "5", "6", "7", "8"]
    assert p.end is not None and p.end.winner == 0
    assert min(cps) >= RULES.orders.cost.move  # never short of an order


# II. Map and economy


def test_economy_the_charges_are_seen_before_they_are_named() -> None:
    told = tell("economy")
    westmarch = "Westmarch"
    assert told.begins("2") == told.first("packet_sent", player=0).tick
    delivered = told.first("packet_delivered", westmarch, player=0).tick
    assert told.ends("2") < delivered  # gone before the next text
    assert told.begins("3") == delivered
    # II.4 stands while Westmarch waits, and goes when its units are fully charged.
    assert told.begins("4") > told.ends("3")
    group = told.group("4", westmarch)
    assert group.charged < group.units
    assert told.ends("4") < told.begins("5")


def test_economy_the_raid_and_the_pocket() -> None:
    told = tell("economy")
    p = told.play
    fallen = told.first("node_captured", "Coldwell", player=1).tick
    # II.5 comes with the first enemy on the road and goes when Coldwell falls.
    assert told.begins("5") < fallen
    assert told.ends("5") == fallen - 1
    # II.6: Westmarch is cut off, and has not lost a charge yet.
    pocket = told.seen["6"].nodes[p.ids["Westmarch"]]
    assert told.begins("6") > fallen
    assert pocket.flow_pocket and pocket.starve_in is not None
    assert not p.seen("starvation")
    assert p.end is not None
    assert p.end.tick > told.first("node_captured", "Coldwell", player=0).tick


# III. Building


def test_building_the_payment_and_the_buildings() -> None:
    told = tell("building")
    p = told.play
    paid = p.seen("build_paid")
    assert [(e.data["kind"], e.data["units"], e.data["owed"]) for e in paid] == [
        ("barracks", 3, 0),
        ("factory", 2, 0),
    ]
    # III.2: the warehouse was empty and the units paid with theirs.
    assert told.begins("2") > paid[0].tick
    group = told.group("2", "Fernhill")
    assert (group.units, group.charged) == (3, 0)
    assert told.begins("3") == told.first("barracks_built", "Fernhill").tick
    # III.4 stands from the order until the unit is ready.
    recruited = told.first("recruited", player=0).tick
    assert told.begins("4") == told.begins("3") + 1
    assert told.ends("4") == recruited - 1
    assert told.begins("5") > recruited
    assert told.begins("6") > told.first("factory_built", "Millbrook").tick
    factories = told.seen["6"].nodes[p.ids["Millbrook"]]
    assert factories.factory


@pytest.mark.parametrize("pick", [Stance.ECONOMY, Stance.WAR])
def test_building_ends_with_any_stance(pick: Stance) -> None:
    told = tell("building", b7=lambda p: p.order(wire.SetStanceCmd(stance=pick)))
    (changed,) = told.play.seen("stance_changed", player=0)
    assert changed.tick == told.begins("7") + 1
    assert told.play.runner.match.state.players[0].stance is pick


# IV. Attack and fight


def test_attack_every_stop_of_the_first_fight_has_its_shot() -> None:
    told = tell("attack")
    ashwood = told.play.ids["Ashwood"]
    started = told.first("fight_started", "Ashwood").tick
    first, second, third = told.play.seen("fight_round", node=ashwood)[:3]
    # IV.2 between the contact and the first round: the lines stand, nobody has fired.
    assert started < told.begins("2") < first.tick
    # IV.3 at the first round: both sides fire and nobody falls.
    assert told.begins("3") == first.tick
    assert (first.data["shots_0"], first.data["shots_1"]) == (1, 1)
    assert (first.data["losses_0"], first.data["losses_1"]) == (0, 0)
    assert (second.data["losses_0"], second.data["losses_1"]) == (0, 0)
    # IV.4 at the round where a shot met none and killed a unit.
    assert told.begins("4") == third.tick
    assert (third.data["shots_0"], third.data["shots_1"]) == (1, 0)
    assert (third.data["losses_0"], third.data["losses_1"]) == (0, 1)
    # IV.5: beaten, without a charge, on the way back.
    lost = told.first("fight_ended", "Ashwood")
    assert (lost.data["winner"], lost.data["captured"]) == (1, False)
    assert told.begins("5") > lost.tick
    assert all(g.charged == 0 for g in told.seen["5"].groups if not isinstance(g.location, AtNode))


def test_attack_the_planned_order_wins() -> None:
    told = tell("attack")
    p = told.play
    # IV.6 until the group is whole again, IV.7 then.
    assert told.ends("6") < told.begins("7")
    group = told.group("7", "Fernhold")
    assert (group.units, group.charged) == (3, 3)
    # IV.8 with the first charge taken, until the group sets off.
    charged = [e.tick for e in p.seen("plan_charged", player=0)]
    assert len(charged) == 3 and told.begins("8") == charged[0]
    assert told.ends("8") >= charged[-1]
    # IV.9 at the first round of the second fight: the bonus fires, the own charges stay.
    rounds = [e for e in p.seen("fight_round", node=p.ids["Ashwood"]) if e.tick > charged[-1]]
    assert told.begins("9") == rounds[0].tick
    assert rounds[0].data["virtual_0"] == 1
    assert sum(g.charged for g in told.seen["9"].groups) >= 3
    # IV.10 after the capture; the clock of a minute starts with it.
    taken = told.first("node_captured", "Ashwood", player=0).tick
    assert told.begins("10") > taken
    clock = next(b.clock for b in CHAPTERS["attack"].beats if b.id == "10")
    assert clock is not None and p.director.message().clock_end == told.begins("10") + clock
    # IV.11 with the group whole again, and the capital ends the chapter.
    group = told.group("11", "Ashwood")
    assert group.charged == group.units
    assert p.end is not None
    assert (p.end.reason, p.end.winner) == (EndReason.CAPITAL_CAPTURED, 0)


def test_attack_the_enemy_takes_old_mill_without_a_planned_order() -> None:
    """Owner 2026-12-30: no card explained the arrow. The group still marches from Thornwick and
    stands in Old Mill from the second fight on, taken at the documented tick 333."""
    told = tell("attack")
    assert not [i for view in told.seen.values() for i in view.intents if i.owner != 0]
    assert not any(step.move.planned for step in CHAPTERS["attack"].opponent)
    (taken,) = told.play.seen("node_captured", node=told.play.ids["Old Mill"])
    assert (taken.tick, taken.data["player"]) == (333, 1)


@pytest.mark.parametrize("bonus", [1, 2])
def test_attack_a_smaller_bonus_wins_too(bonus: int) -> None:
    """The card asks for +3; the lock takes any bonus, and no choice strands the player."""
    told = tell("attack", b7=lambda p: p.move("Fernhold", "Ashwood", bonus=bonus))
    assert told.play.seen("node_captured", player=0, node=told.play.ids["Ashwood"])


def test_attack_plan_on_the_capital_ends_by_the_clock() -> None:
    """A planned order on Stormcrown is allowed (review 5): Ashwood's warehouse is empty, so the
    plan gathers nothing before the clock runs out, and the chapter ends as won by VP."""
    p = Play("attack", ALLOWED["attack"], free=stance)
    p.probed.update(b.id for b in CHAPTERS["attack"].beats)

    def student(p: Play) -> None:
        if not p.runner.paused or p.beat is None:
            return
        if p.beat == "11":
            p.move("Ashwood", "Stormcrown", bonus=3)
        else:
            ORDERS["attack"].get(p.beat, Play.resume)(p)

    p.play(student)
    assert p.director.done and p.director.by_clock
    assert not p.seen("node_captured", player=0, node=p.ids["Stormcrown"])
    clock_end = p.director.message().clock_end
    assert p.end is not None and clock_end is not None and p.end.tick == clock_end + 1
    assert (p.end.reason, p.end.winner) == (EndReason.FORFEIT, 0)
    assert p.end.vp[0] > p.end.vp[1]  # the player leads on VP: the Seal says so truly


def test_attack_stance_is_open_and_ends_no_pause() -> None:
    def student(p: Play) -> None:
        if p.beat == "1" and p.runner.paused:
            p.order(wire.SetStanceCmd(stance=Stance.ECONOMY))
            assert p.runner.paused  # no answer to the card: it still waits
            p.move("Fernhold", "Ashwood")
        elif p.beat == "2":
            p.order(wire.ForfeitCmd())

    p = Play("attack", ALLOWED["attack"], free=stance)
    p.play(student)
    assert [e.tick for e in p.seen("stance_changed", player=0)] == [1]
    assert p.runner.match.state.players[0].stance is Stance.ECONOMY


# V. Defence


def test_defence_the_mountains_hold() -> None:
    told = tell("defence")
    p = told.play
    highcrag = p.ids["Highcrag"]
    # V.1 while the enemy walks, until the fight.
    started = told.first("fight_started", "Highcrag").tick
    assert told.begins("1") < started and told.ends("1") == started - 1
    # V.2 at the round where the bonus shot of the mountains fires.
    rounds = p.seen("fight_round", node=highcrag)
    assert told.begins("2") == rounds[0].tick and rounds[0].data["virtual_0"] == 1
    # V.3 after the fight: held, the bigger group is on its way home without a charge.
    (held,) = p.seen("fight_ended", node=highcrag)
    assert held.data["winner"] == 0 and held.data["captured"] is False
    assert told.begins("3") > held.tick


def test_defence_the_fort_the_help_and_the_plains() -> None:
    told = tell("defence")
    p = told.play
    flatford = p.ids["Flatford"]
    # V.5 right after the order of the fort: the line is still being built.
    assert told.begins("5") == told.begins("4") + 1
    assert p.seen("road_fort_built", player=0)[0].tick > told.begins("5")
    (toll,) = p.seen("toll_taken", player=0)
    assert toll.data["charges"] == 2
    # V.6 at the contact on the plains: a charge burns before the first shot (DEC-45).
    contact, first = p.seen("fight_round", node=flatford)[:2]
    assert (contact.data["burned_0"], contact.data["shots_0"]) == (1, 0)
    assert contact.tick <= told.begins("6") < first.tick
    (ended,) = p.seen("fight_ended", node=flatford)
    assert ended.data["winner"] == 0
    assert p.end is not None and p.end.tick == ended.tick + 1


# Advanced -----------------------------------------------------------------------------------


def test_group_orders_plays_at_the_documented_ticks() -> None:
    def student(p: Play) -> None:
        if p.beat == "1" and p.runner.paused:
            groups = (p.gid("Fernhold"), p.gid("Lowfield"))
            p.order(wire.GroupMoveCmd(groups=groups, dest=p.ids["Ashwood"], planned=False))

    allowed = {
        "1": only(("group_move", frozenset({"Fernhold", "Lowfield"}), "Ashwood", False)),
    }
    p = Play("group-orders", allowed, free=stance)
    p.play(student)
    assert p.beats == [(0, "1"), (1, "3"), (246, "5")]  # no A1.4 (#1075); A1.5 25 ticks after 221
    ashwood = p.ids["Ashwood"]
    assert sorted(e.tick for e in p.seen("group_arrived", node=ashwood)) == [141, 141]
    (fight,) = p.seen("fight_ended", node=ashwood)
    assert (fight.tick, fight.data["shots_0"], fight.data["shots_1"]) == (221, 4, 2)
    assert p.size("Ashwood") == (5, 0)
    assert p.end is not None and p.end.tick == 247 and p.end.winner == 0  # the goal waits for A1.5


def test_supply_distribution_plays_at_the_documented_ticks() -> None:
    def student(p: Play) -> None:
        continues(p, "1", "2", "3", "5")
        view = p.view()
        if p.tick == 30:
            assert len(view.packets) == 4
        if p.tick == 120:
            assert view.nodes[p.ids["Coldwell"]].front_dist == 0
        if p.beat == "4" and p.runner.paused:
            p.move("Fernhold", "Ashwood")
        if p.tick == 346:
            assert p.size("Ashwood") == (3, 1)

    p = Play(
        "supply-distribution", {"4": only(("move", "Fernhold", "Ashwood", False))}, free=stance
    )
    p.play(student)
    assert p.beats == [
        (0, "1"),
        (0, "1W"),
        (30, "2"),
        (30, "2W"),
        (95, "3"),
        (95, "3W"),
        (188, "4"),
        (300, "5"),
        (300, "5W"),
    ]
    names = p.names

    def sent(src: str, dst: str) -> list[int]:
        return [
            e.tick
            for e in p.seen("packet_sent", player=0)
            if names[int(str(e.data["from_node"]))] == src
            and names[int(str(e.data["to_node"]))] == dst
        ]

    assert sent("Highhold", "Millbrook")[:3] == [10, 20, 30]
    assert sent("Highhold", "Coldwell")[0] == 10
    assert sent("Coldwell", "Lowfield") == [70]
    assert [e.tick for e in p.seen("packet_lost", player=0)] == [83]
    assert sent("Millbrook", "Fernhold")[:4] == [70, 80, 140, 310]
    assert sent("Fernhold", "Ashwood")[:4] == [300, 310, 350, 360]
    ashwood = p.ids["Ashwood"]
    assert [e.tick for e in p.seen("fight_round", node=ashwood)] == [278, 298]
    assert p.seen("node_captured", 298, player=0, node=ashwood)
    assert p.end is not None and p.end.tick == 397 and p.end.winner == 0  # full at 396


@pytest.mark.parametrize("chapter_id", sorted(CHAPTERS))
def test_leaving_is_always_allowed(chapter_id: str) -> None:
    p = Play(chapter_id, {})
    p.order(wire.ForfeitCmd())
    assert not p.runner.paused  # leaving ends the pause of a card
    p.runner.step()
    p._drain()  # pyright: ignore[reportPrivateUsage]
    assert p.end is not None and p.end.reason is EndReason.FORFEIT and p.end.winner == 1
