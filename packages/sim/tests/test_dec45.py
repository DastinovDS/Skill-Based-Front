"""Plains: the defender burns a charge in the tick of contact (DEC-45, #778, #1083).

Expected values come from the table of DEC-45 (mechanics.md, section 4), worked out by hand with
``shots_per_round = 1``, attacker first. Every kept ruleset burns (#894: the silence of DEC-24,
item F2, in every round was removed with the rulesets without the key); ``BURN`` is ``mvp-5``
(retreat after the nearest round, a free capture) with the pace of DEC-32 pinned.

The setup is the line of ``test_combat.py``: ``0 - 1 - 2`` (30 ticks per edge), node 1 on plains in
the hands of the defender, the attacker arrives over its edge in tick 1 (contact ``t = 1``, rounds
at 21, 41, 61 with ``round_ticks = 20``). Every row is played with the attacker as player 0 and as
player 1.
"""

import json
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import pytest

from gow_sim.commands import Command, Move, PlayerCommand, apply_commands
from gow_sim.maps import PLAYERS, MapDef, parse_map
from gow_sim.ruleset import Ruleset, load_ruleset
from gow_sim.state import (
    AtNode,
    Event,
    FightRound,
    GameState,
    Group,
    Mode,
    OnEdge,
    Order,
    from_canonical,
    initial_state,
    state_hash,
    to_canonical,
)
from gow_sim.systems.combat import Fighter, Side, burn, combat
from gow_sim.systems.movement import leg, movement
from gow_sim.systems.orders import active_bonuses, orders
from gow_sim.view import project

ROOT = Path(__file__).resolve().parents[3]
TESTS_DIR = Path(__file__).resolve().parent
_MVP5 = load_ruleset(ROOT / "rulesets" / "mvp-5.toml")
BURN = replace(
    _MVP5,
    combat=replace(_MVP5.combat, round_ticks=20, shots_per_round=1),
    capture=replace(_MVP5.capture, charge_cost=0),
)
MVP7 = load_ruleset(ROOT / "rulesets" / "mvp-7.toml")
"""The played ruleset: no retreat (DEC-40), a capture costs a charge (DEC-38)."""
KEY = bytes(range(32))
CONTACT = 1
ROUND = BURN.combat.round_ticks


def line(terrain: str, owner: int | None) -> MapDef:
    """``0 - 1 - 2``: capitals of the players at the ends, node 1 of ``owner`` on ``terrain``."""
    nodes: list[dict[str, Any]] = [
        {
            "id": i,
            "name": f"n{i}",
            "x": 10 * i,
            "y": 10,
            "terrain": terrain if i == 1 else "forest",
            "vp": 1,
            "kind": "capital" if i != 1 else "city_large",
            "capital_of": {0: 0, 2: 1}.get(i),
            "start_owner": {0: 0, 1: owner, 2: 1}[i],
            "start_units": 0,
            "start_charged": 0,
            "start_stock": 0,
        }
        for i in range(3)
    ]
    edges = [
        {"id": i, "a": i, "b": i + 1, "max_level": 3, "travel_ticks": 30, "border_permille": 500}
        for i in range(2)
    ]
    return parse_map(
        {
            "meta": {"name": "l", "version": 1, "symmetry": "rot180", "width": 100, "height": 20},
            "nodes": nodes,
            "edges": edges,
            "mirror": {"nodes": {"0": 2, "1": 1, "2": 0}, "edges": {"0": 1, "1": 0}},
        }
    )


def add(
    state: GameState, owner: int, units: int, charged: int, loc: AtNode | OnEdge, **kw: Any
) -> int:
    gid = state.new_id()
    state.groups[gid] = Group(gid, owner, units, charged, Mode.ATTACK, loc, **kw)
    return gid


class Run:
    """A fight in node 1 with ``attacker`` coming from its capital; ``d`` is the defender."""

    def __init__(self, rules: Ruleset, attacker: int = 0, terrain: str = "plains") -> None:
        self.rules = rules
        self.a = attacker
        self.d = 1 - attacker
        self.state = initial_state(line(terrain, self.d), rules)
        self.seq = 0

    @property
    def home_d(self) -> int:
        return 2 if self.a == 0 else 0

    def on_way(self, player: int, ticks_left: int = 1) -> OnEdge:
        """On the edge from the capital of ``player`` to node 1, ``ticks_left`` ticks away."""
        home = 0 if player == 0 else 2
        edge = 0 if player == 0 else 1
        way = leg(self.state.map, self.rules, edge, 1)
        return OnEdge(edge, home, way.progress(way.ticks - ticks_left))

    def attack(self, units: int, charged: int, plan: int = 0) -> int:
        order = Order((1,), plan > 0, 0)
        return add(self.state, self.a, units, charged, self.on_way(self.a), order=order, bonus=plan)

    def hold(self, units: int, charged: int) -> int:
        return add(self.state, self.d, units, charged, AtNode(1))

    def step(self, *cmds: tuple[int, Command]) -> list[Event]:
        state = self.state
        state.tick += 1
        batch: list[PlayerCommand] = []
        for player, cmd in cmds:
            batch.append(PlayerCommand(player, self.seq, cmd))
            self.seq += 1
        _, events = apply_commands(state, self.rules, batch)
        state.events = events
        state.events += movement(state, self.rules)
        state.events += combat(state, self.rules, active_bonuses(state))
        state.events += orders(state, self.rules)
        return list(state.events)

    def to_end(self, limit: int = 200) -> Event:
        for _ in range(limit):
            found = [e for e in self.step() if e.kind == "fight_ended"]
            if found:
                return found[0]
        raise AssertionError("the fight does not end")

    def side(self, player: int) -> tuple[int, int]:
        groups = [g for g in self.state.groups.values() if g.owner == player]
        return (sum(g.units for g in groups), sum(g.charged for g in groups))

    def rounds(self, events: list[Event]) -> list[Event]:
        return [e for e in events if e.kind == "fight_round"]


# The table ---------------------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Row:
    """A row of the DEC-45 table: the sides ``(units, charged)``, the plan bonus, then the result
    under the burn."""

    name: str
    attack: tuple[int, int]
    defense: tuple[int, int]
    end: int
    """Ticks from the contact to the end of the fight."""
    attack_after: tuple[int, int]
    defense_after: tuple[int, int]
    shots: tuple[int, int]
    """Attack and defense, virtual ones included."""
    burned: int
    captured: bool
    plan: int = 0


ROWS = [
    Row("row8", (2, 2), (2, 2), 40, (2, 0), (1, 0), (2, 1), 1, False),
    Row("one_on_one", (1, 1), (1, 1), 20, (1, 0), (0, 0), (1, 0), 1, True),
    Row("row2", (3, 3), (2, 2), 60, (3, 0), (0, 0), (3, 1), 1, True),
    Row("row3", (4, 4), (2, 2), 60, (4, 1), (0, 0), (3, 1), 1, True),
    Row("row4", (1, 1), (10, 0), 20, (1, 0), (9, 0), (1, 0), 0, False),
    Row("empty_attack", (1, 0), (1, 1), 0, (1, 0), (1, 1), (0, 0), 0, False),
    Row("empty_attack_2", (1, 0), (2, 2), 20, (0, 0), (2, 0), (0, 1), 1, False),
    Row("spare_unit", (1, 1), (3, 1), 20, (1, 0), (2, 0), (1, 0), 1, False),
    Row("two_charged", (2, 2), (3, 2), 40, (2, 0), (2, 0), (2, 1), 1, False),
    Row("row9", (2, 2), (2, 2), 60, (2, 1), (0, 0), (3, 1), 1, True, plan=2),
]


def play(row: Row, rules: Ruleset, attacker: int) -> tuple[Run, Event, list[tuple[int, int]]]:
    """The fight of a row to its end; the last value: ``(tick, charges)`` of every burn."""
    run = Run(rules, attacker)
    run.attack(*row.attack, plan=row.plan)
    run.hold(*row.defense)
    burned: list[tuple[int, int]] = []
    for _ in range(200):
        events = run.step()
        for e in run.rounds(events):
            assert e.get(f"burned_{run.a}") == 0
            charges = e.get(f"burned_{run.d}")
            assert isinstance(charges, int)
            if charges > 0:
                burned.append((e.tick, charges))
        found = [e for e in events if e.kind == "fight_ended"]
        if found:
            return run, found[0], burned
    raise AssertionError("the fight does not end")


@pytest.mark.parametrize("attacker", PLAYERS, ids=["a=p0", "a=p1"])
@pytest.mark.parametrize("row", ROWS, ids=lambda r: r.name)
def test_the_table_under_the_burn(row: Row, attacker: int) -> None:
    run, end, burned = play(row, BURN, attacker)
    assert run.state.tick == CONTACT + row.end
    assert run.side(run.a) == row.attack_after
    assert run.side(run.d) == row.defense_after
    assert (end.get(f"shots_{run.a}"), end.get(f"shots_{run.d}")) == row.shots
    assert end.get("captured") is row.captured
    assert burned == ([(CONTACT, row.burned)] if row.burned else []), "only the contact burns"


# Every small fight --------------------------------------------------------------------------------

Stack = tuple[int, int]
"""``(units, charged)``."""


@dataclass(frozen=True, slots=True)
class Small:
    """A small fight on plains: the ruleset, the attack with its plan bonus, the groups of the
    defense and at most one reinforcement, ``(side, ticks after the contact, stack)``."""

    rules: str
    attack: Stack
    plan: int
    defense: tuple[Stack, ...]
    join: tuple[str, int, Stack] | None = None


def stacks(most: int) -> list[Stack]:
    return [(u, c) for u in range(1, most + 1) for c in range(u + 1)]


def small_fights() -> list[Small]:
    """1 to 4 units a side with any charges and a plan bonus of 0 to 2 (at most the charged,
    DEC-29), the defense also as two groups of 1 or 2 units; then the same place with a
    reinforcement of either side in the tick of contact, before the first round and after it."""
    out: list[Small] = []
    for rules in ("mvp-5", "mvp-7"):
        for attack in stacks(4):
            for plan in range(min(2, attack[1]) + 1):
                out += [Small(rules, attack, plan, (d,)) for d in stacks(4)]
            for i, d in enumerate(stacks(2)):
                out += [Small(rules, attack, 0, (d, e)) for e in stacks(2)[i:]]
    for attack in ((1, 1), (2, 1), (2, 2), (3, 3)):
        for defense in ((1, 1), (2, 1), (2, 2), (3, 2)):
            for side in ("a", "d"):
                for ticks in (0, 10, 30):
                    for stack in ((1, 0), (1, 1), (2, 1)):
                        join = (side, ticks, stack)
                        out.append(Small("mvp-7", attack, 0, (defense,), join))
    return out


def outcome(small: Small, attacker: int) -> list[int | str | bool | None]:
    """``[end, winner, captured, losses, units, charged]`` of a small fight, the last three as
    attack, defense; ``end`` in ticks from the contact, the winner ``a``, ``d`` or ``None``."""
    run = Run(BURN if small.rules == "mvp-5" else MVP7, attacker)
    run.attack(*small.attack, plan=small.plan)
    for stack in small.defense:
        run.hold(*stack)
    if small.join is not None:
        side, ticks, stack = small.join
        player = run.a if side == "a" else run.d
        way = run.on_way(player, ticks + 1)
        add(run.state, player, *stack, way, order=Order((1,), False, 0))
    end = run.to_end()
    winner = {run.a: "a", run.d: "d"}.get(end.get("winner"))  # pyright: ignore
    (ua, ca), (ud, cd) = run.side(run.a), run.side(run.d)
    losses = (end.get(f"losses_{run.a}"), end.get(f"losses_{run.d}"))
    return [run.state.tick - CONTACT, winner, end.get("captured"), *losses, ua, ud, ca, cd]  # pyright: ignore


def test_every_small_fight_ends_as_with_the_burn_in_the_first_round() -> None:
    """The burn moved from the first round to the contact (#1083) and changed no outcome. The
    results of ``dec45_small_fights.json`` were recorded with this ``outcome()`` from the
    simulation before the move (``SIM_VERSION`` 52), in the order of ``small_fights()``; they are
    not to be recorded again from later code."""
    before = json.loads((TESTS_DIR / "dec45_small_fights.json").read_text(encoding="utf-8"))
    fights = small_fights()
    assert len(before) == len(fights)
    for attacker in PLAYERS:
        changed = [
            (small, was, now)
            for small, was in zip(fights, before, strict=True)
            if (now := outcome(small, attacker)) != was
        ]
        assert changed == []


# Terrain ------------------------------------------------------------------------------------------


@pytest.mark.parametrize("terrain", ["forest", "mountains"])
def test_no_burn_without_a_negative_terrain(terrain: str) -> None:
    run = Run(BURN, terrain=terrain)
    run.attack(2, 2)
    run.hold(2, 2)
    assert run.rounds(run.step()) == [], "nothing happens in the tick of contact"
    while run.state.tick < CONTACT + ROUND:
        run.step()
    (played,) = run.rounds(run.state.events)
    assert played.get(f"burned_{run.d}") == 0


def test_a_discharged_defender_burns_nothing_even_after_a_reinforcement() -> None:
    """Item F2: the condition is checked once, at contact. 2 discharged at contact, a charged group
    joins before the first round: no terrain in this fight, so all its charges shoot."""
    run = Run(BURN)
    run.attack(2, 2)
    run.hold(2, 0)
    add(run.state, run.d, 1, 1, run.on_way(run.d, 5), order=Order((1,), False, 0))
    run.step()
    assert run.state.fights
    (fight,) = run.state.fights.values()
    assert fight.mute == (0, 0)
    while run.state.tick < CONTACT + ROUND:
        run.step()
    assert run.rounds(run.state.events)[0].get(f"burned_{run.d}") == 0
    assert run.rounds(run.state.events)[0].get(f"shots_{run.d}") == 1


def test_an_edge_fight_burns_nothing() -> None:
    """Item F3: no terrain on an edge, the ends of this one on plains or not."""
    state = initial_state(line("plains", None), BURN)
    x = OnEdge(0, 0, 466)
    add(state, 0, 2, 2, x, order=Order((1,), False, 0))
    add(state, 1, 2, 2, OnEdge(0, 1, 466), order=Order((0,), False, 0))
    run = Run(BURN)
    run.state = state
    assert run.rounds(run.step()) == [], "nothing happens in the tick of contact"
    assert run.side(0) == (2, 2) and run.side(1) == (2, 2)
    end = run.to_end()
    assert end.get("edge") == 0
    assert run.side(0) == (2, 0) and run.side(1) == (2, 0)
    assert end.get("shots_0") == 2 and end.get("shots_1") == 2


def test_a_neutral_node_burns_nothing() -> None:
    """Item F3: both arrive in a neutral plains node: a symmetric fight without terrain."""
    run = Run(BURN)
    run.state = initial_state(line("plains", None), BURN)
    add(run.state, 0, 2, 2, run.on_way(0), order=Order((1,), False, 0))
    add(run.state, 1, 2, 2, run.on_way(1), order=Order((1,), False, 0))
    assert run.rounds(run.step()) == [], "nothing happens in the tick of contact"
    assert run.state.fights
    assert run.side(0) == (2, 2) and run.side(1) == (2, 2)
    end = run.to_end()
    assert end.get("shots_0") == 2 and end.get("shots_1") == 2


# Reinforcements and retreat ----------------------------------------------------------------------


def test_a_reinforcement_after_the_first_round() -> None:
    """Row 20 on plains: attack 3/3, defense 2/2, G (2/2) arrives in `t+30`, between r1 and r2.
    Burn: 2 units 1 charged; r1 canc. (2 / 0); G joins (2 / 2); r2 canc. (1 / 1); r3 canc. (0 / 0).
    The defender made 3 real shots."""
    rules, after = BURN, (4, 0)
    run = Run(rules)
    run.attack(3, 3)
    run.hold(2, 2)
    add(run.state, run.d, 2, 2, run.on_way(run.d, 31), order=Order((1,), False, 0))
    end = run.to_end()
    assert run.state.tick == CONTACT + 3 * ROUND
    assert run.side(run.a) == (3, 0)
    assert run.side(run.d) == after
    assert end.get(f"shots_{run.d}") == 3


def test_a_reinforcement_before_the_first_round() -> None:
    """P13: attack 2/2, defense 1/1, G (1/1) arrives in `t+10`, before r1. The burn took the charge
    of the defense at contact, G keeps its own: 2 units 1 charged; r1 canc. (1 / 0); r2 the attack
    kills 1. As row 8."""
    rules, after = BURN, (1, 0)
    run = Run(rules)
    run.attack(2, 2)
    d = run.hold(1, 1)
    g = add(run.state, run.d, 1, 1, run.on_way(run.d, 11), order=Order((1,), False, 0))
    run.step()
    assert run.state.groups[d].charged == 0
    while run.state.tick < CONTACT + 10:
        assert run.rounds(run.step()) == [], "no second burn"
    assert run.state.groups[g].fight is not None
    assert run.state.groups[g].charged == 1
    end = run.to_end()
    assert run.state.tick == CONTACT + 2 * ROUND
    assert run.side(run.a) == (2, 0)
    assert run.side(run.d) == after
    assert end.get(f"shots_{run.d}") == 1


def test_a_reinforcement_in_the_tick_of_contact_joins_before_the_burn() -> None:
    """P17: it counts for the choice of the group. Defense 1/1, G 2/2 arrives with the attack: G has
    the most charged, so the charge is burned from G; r1 and r2 cancel the two charges left."""
    run = Run(BURN)
    run.attack(2, 2)
    d = run.hold(1, 1)
    g = add(run.state, run.d, 2, 2, run.on_way(run.d), order=Order((1,), False, 0))
    (told,) = run.rounds(run.step())
    assert told.get(f"burned_{run.d}") == 1
    assert (run.state.groups[d].charged, run.state.groups[g].charged) == (1, 1)
    run.to_end()
    assert run.state.tick == CONTACT + 2 * ROUND
    assert run.side(run.a) == (2, 0) and run.side(run.d) == (3, 0)


def test_a_reinforcement_in_the_tick_of_contact_counts_for_the_check() -> None:
    """P18: 1 discharged against 1/1 ends at contact (P6), but with G (1/1) arriving in
    that tick a charge is left after the burn: the fight goes on and burns one."""
    run = Run(BURN)
    run.attack(1, 0)
    run.hold(1, 1)
    add(run.state, run.d, 1, 1, run.on_way(run.d), order=Order((1,), False, 0))
    events = run.step()
    assert not [e for e in events if e.kind == "fight_ended"]
    assert [e.get(f"burned_{run.d}") for e in run.rounds(events)] == [1]
    assert run.side(run.d) == (2, 1)
    run.to_end()
    assert run.state.tick == CONTACT + ROUND
    assert run.side(run.a) == (0, 0) and run.side(run.d) == (2, 0)


def test_a_retreat_after_the_first_round() -> None:
    """Row 21 on plains, the `Move` before r1: attack 4/4, defense 2/2. Burn, r1 canc. (3 / 0), the
    defense leaves after r1 and the node falls in `t+20` to 4 units 3 charged. One real shot; the
    burned charge did not leave with the group."""
    rules, after = BURN, (2, 0)
    run = Run(rules)
    run.attack(4, 4)
    d = run.hold(2, 2)
    run.step()
    run.step((run.d, Move(d, run.home_d)))
    end = run.to_end()
    assert run.state.tick == CONTACT + ROUND
    assert end.get("captured") is True
    assert run.side(run.a) == (4, 3)
    assert run.side(run.d) == after
    assert end.get(f"shots_{run.d}") == 1


def test_a_retreat_between_the_rounds() -> None:
    """Row 21 on plains as it stands: the `Move` in `t+24`. Burn, r1 canc. (3 / 0), r2 the attack
    kills 1, the defense leaves after r2 and the node falls in `t+40` to 4 units 2 charged."""
    rules, after = BURN, (1, 0)
    run = Run(rules)
    run.attack(4, 4)
    d = run.hold(2, 2)
    while run.state.tick < CONTACT + ROUND + 3:
        run.step()
    run.step((run.d, Move(d, run.home_d)))
    run.to_end()
    assert run.state.tick == CONTACT + 2 * ROUND
    assert run.side(run.a) == (4, 2)
    assert run.side(run.d) == after


def test_what_stays_after_a_group_left_shoots() -> None:
    """DEC-45, item 3: after the burn nothing is silent, so the split of a side by a
    retreat counts. A 4/4; D 2/2 ordered away, G 1/1 stays. Burn from D (rule 7: most charged);
    r1 D shoots (1 and 1: the lower id), canc. (A 3); D leaves 2/0. r2 G shoots, canc. (A 2);
    r3 A kills G: `t+60`, A 4/1."""
    for rules, (rounds, attack, leaver) in {BURN: (3, (4, 1), (2, 0))}.items():
        run = Run(rules)
        run.attack(4, 4)
        d = run.hold(2, 2)
        run.hold(1, 1)
        run.step()
        run.step((run.d, Move(d, run.home_d)))
        end = run.to_end()
        assert run.state.tick == CONTACT + rounds * ROUND
        assert run.side(run.a) == attack
        assert (run.state.groups[d].units, run.state.groups[d].charged) == leaver
        assert end.get("captured") is True


# The burn itself ---------------------------------------------------------------------------------


def test_the_group_that_burns_is_chosen_like_a_shooter() -> None:
    """Rule 7: the group with the most charged, ties to the lower id."""
    sides = (
        Side([Fighter(7, 2, 2)]),
        Side([Fighter(3, 2, 1), Fighter(5, 3, 3), Fighter(6, 3, 3)], mute=2),
    )
    assert burn(sides) == (0, 2)
    assert [(f.id, f.charged) for f in sides[1].groups] == [(3, 1), (5, 2), (6, 2)]
    assert sides[1].mute == 0


def test_the_burn_never_takes_more_than_there_is() -> None:
    """``-mod`` above the charged of the side: all that is there, and no more."""
    sides = (Side([Fighter(7, 2, 2)]), Side([Fighter(3, 2, 1)], mute=3))
    assert burn(sides) == (0, 1)
    assert sides[1].groups[0].charged == 0


def test_a_deep_modifier_burns_every_charge_there_is() -> None:
    """P21: 2 charged under a modifier of -3 lose both at contact; against an attack
    without a charge nobody can shoot, so nothing burns (item 4)."""
    deep = replace(BURN.terrain.defense_mod, plains=-3)
    rules = replace(BURN, terrain=replace(BURN.terrain, defense_mod=deep))
    run = Run(rules)
    run.attack(1, 1)
    run.hold(2, 2)
    (told,) = run.rounds(run.step())
    assert told.get(f"burned_{run.d}") == 2
    assert run.side(run.d) == (2, 0)
    run.to_end()
    assert run.state.tick == CONTACT + ROUND
    assert run.side(run.a) == (1, 0) and run.side(run.d) == (1, 0)
    run = Run(rules)
    run.attack(1, 0)
    run.hold(2, 2)
    events = run.step()
    assert [e for e in events if e.kind == "fight_ended"] and run.rounds(events) == []
    assert run.side(run.d) == (2, 2)


def test_a_side_gone_before_the_first_round_does_not_bring_the_charge_back() -> None:
    """P19: the attack is gone (over-capacity, DEC-24 H3) in `t+5`: the fight ends there,
    the charge was burned at contact."""
    run = Run(BURN)
    a = run.attack(2, 2)
    run.hold(2, 2)
    while run.state.tick < CONTACT + 4:
        run.step()
    del run.state.groups[a]
    events = run.step()
    assert [e for e in events if e.kind == "fight_ended"] and run.rounds(events) == []
    assert run.side(run.d) == (2, 1)


def test_starvation_takes_from_what_the_burn_left() -> None:
    """P20: defense 2/2, burned to 1 at contact, the last charge starved (DEC-24 H2)
    before the first round: no second burn, the attack kills a unit in r1."""
    run = Run(BURN)
    run.attack(2, 2)
    d = run.hold(2, 2)
    run.step()
    assert run.state.groups[d].charged == 1
    run.state.groups[d].charged = 0
    while run.state.tick < CONTACT + ROUND:
        run.step()
    (played,) = run.rounds(run.state.events)
    assert played.get(f"burned_{run.d}") == 0
    assert played.get(f"losses_{run.d}") == 1
    end = run.to_end()
    assert run.state.tick == CONTACT + 2 * ROUND
    assert end.get("captured") is True and run.side(run.a) == (2, 0)


def test_a_fight_that_ends_at_contact_burns_nothing() -> None:
    """P6: 1 discharged arrives at 1/1 on plains: nobody can shoot (the charge will not), the fight
    ends at contact, as under item F2, and the defender keeps the charge."""
    run = Run(BURN)
    run.attack(1, 0)
    run.hold(1, 1)
    events = run.step()
    assert [e for e in events if e.kind == "fight_ended"]
    assert run.rounds(events) == []
    assert run.side(run.d) == (1, 1)


def test_the_burn_is_one_round_before_the_first_shots() -> None:
    """Row 8: the burn is told in the tick of contact, without a shot, a loss or a spent charge; the
    defender shoots in r1, so the attack gets no free kill."""
    run = Run(BURN)
    run.attack(2, 2)
    run.hold(2, 2)
    (told,) = run.rounds(run.step())
    assert told.tick == CONTACT
    assert told.get(f"burned_{run.d}") == 1 and told.get(f"burned_{run.a}") == 0
    for p in PLAYERS:
        for kind in ("shots", "virtual", "losses", "spent"):
            assert told.get(f"{kind}_{p}") == 0
    assert run.side(run.d) == (2, 1)
    (fight,) = run.state.fights.values()
    assert (fight.mute, fight.shots, fight.next_round) == ((0, 0), (0, 0), CONTACT + ROUND)
    while run.state.tick < CONTACT + ROUND:
        run.step()
    (played,) = run.rounds(run.state.events)
    assert played.get(f"burned_{run.d}") == 0
    assert played.get(f"shots_{run.d}") == 1
    assert played.get(f"spent_{run.d}") == 1
    assert played.get(f"losses_{run.d}") == 0
    assert run.side(run.d) == (2, 0)


# View, events and the canonical form -------------------------------------------------------------


def test_both_players_see_the_burn_in_the_tick_of_contact() -> None:
    """A fog test (AGENTS.md 4.4): ``last_round.burned`` is public to both like the rest of a round,
    in the tick of contact, and the charge is off the defender's count; ``mute`` is 0."""
    run = Run(BURN)
    run.attack(2, 2)
    run.hold(2, 2)
    run.step()
    for player in PLAYERS:
        (fight,) = project(run.state, BURN, player, KEY).fights
        assert fight.mute == (0, 0)
        assert fight.last_round == FightRound(1, (0, 0), (0, 0), (0, 0), (0, 0), (0, 1))
        if player == run.a:
            assert (fight.enemy_units, fight.enemy_charged) == (2, 1)
    while run.state.tick < CONTACT + ROUND:
        run.step()
    for player in PLAYERS:
        (fight,) = project(run.state, BURN, player, KEY).fights
        assert fight.mute == (0, 0)
        assert fight.last_round == FightRound(21, (1, 1), (0, 0), (1, 1), (0, 0), (0, 0))


def test_the_burn_survives_the_canonical_form() -> None:
    run = Run(BURN)
    run.attack(2, 2)
    run.hold(2, 2)
    run.step()
    copy = from_canonical(to_canonical(run.state))
    (fight,) = copy.fights.values()
    assert fight.last_round == FightRound(1, (0, 0), (0, 0), (0, 0), (0, 0), (0, 1))
    assert state_hash(copy) == state_hash(run.state)


def test_the_same_fight_gives_the_same_hash() -> None:
    hashes: list[str] = []
    for _ in range(2):
        run = Run(BURN)
        run.attack(3, 3)
        run.hold(2, 2)
        run.to_end()
        hashes.append(state_hash(run.state))
    assert hashes[0] == hashes[1]
