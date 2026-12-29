"""Records the cases of the mockup ``recruit-at-city.html`` with the real simulation (#1084).

A sibling of ``../fight-line-up/record.py``: moments of a ``mvp-7`` match on the pool map ``ridge``
are set up, the orders of both players are given and ``gow_sim`` plays them. What is written is only
what player 0 is sent (the wire view of every tick, as a difference from the tick before, and the
wire events), so the queue, its progress, the waiting unit and the walk to a rally point follow
DEC-25 and DEC-48, and nothing of the enemy's recruiting is in the file.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``. ``record.py <out dir> <map>``
records instead every city of any map with three queued: the stack on every ground.
"""

import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

from gow_protocol.convert import events_msgs, snapshot_msg
from gow_protocol.ruleset import RulesetPublic
from gow_sim.commands import (
    CancelRecruit,
    Command,
    Move,
    PlayerCommand,
    Recruit,
    Reject,
    SetRallyPoint,
)
from gow_sim.maps import load_map
from gow_sim.match import Match
from gow_sim.ruleset import load_ruleset
from gow_sim.state import AtNode, FactoryBuild, Group, Mode

ROOT = Path(__file__).resolve().parents[5]
KEY = b"recruit-at-city-mockup-1084"
ME, FOE = 0, 1


@dataclass
class Case:
    """One film: who holds what, who stands where, the orders by tick."""

    name: str
    foe: set[int]
    groups: list[tuple[str, int, int, int, int]]
    """Name, owner, node, units, charged."""
    moves: list[tuple[int, str, int, int]]
    """Tick, group name, destination, bonus of a planned order (0: an ordinary one)."""
    recruits: list[tuple[int, int, int]]
    """Tick, own node, units put into its queue; a negative number cancels."""
    ticks: int
    stock: dict[int, int] = field(default_factory=dict[int, int])
    barracks: set[int] = field(default_factory=set[int])
    factories: set[int] = field(default_factory=set[int])
    builds: dict[int, int] = field(default_factory=dict[int, int])
    """Node to the tick its factory was paid in (it takes 100)."""
    rally: dict[int, int] = field(default_factory=dict[int, int])
    poor: tuple[int, int] = (0, 0)
    """From tick to tick the player has 0.2 CP, else 5."""
    start: int = 0
    """The first tick kept (what goes before only brings the pieces into place)."""


def diff(old: object, new: object) -> object:
    """A structural difference: ``{"=": value}`` a new value, else the changed members by key."""
    if isinstance(old, dict) and isinstance(new, dict) and old.keys() == new.keys():
        return {"~": {k: diff(old[k], new[k]) for k in new if old[k] != new[k]}}
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new):
        return {"#": {str(i): diff(old[i], v) for i, v in enumerate(new) if old[i] != v}}
    return {"=": new}


def play(case: Case, map_name: str = "ridge") -> dict[str, object]:
    mapdef = load_map(ROOT / "maps" / f"{map_name}.json")
    rules = load_ruleset(ROOT / "rulesets" / "mvp-7.toml")
    match = Match(mapdef, rules, KEY)
    state = match.state
    zero = 2400
    state.tick = zero - case.start
    state.groups.clear()
    ids: dict[str, int] = {}
    for node in state.nodes.values():
        node.owner = FOE if node.id in case.foe else ME
        node.warehouse = case.stock.get(node.id, 0)
        if mapdef.nodes[node.id].kind.value != "capital":
            node.has_barracks = node.id in case.barracks
            node.factory = node.owner if node.id in case.factories else None
    for name, owner, at, units, charged in case.groups:
        gid = state.new_id()
        ids[name] = gid
        state.groups[gid] = Group(gid, owner, units, charged, Mode.ATTACK, AtNode(at))
    first: dict[str, object] | None = None
    last: object = None
    diffs: list[object] = []
    events: list[object] = []
    seq = 0
    for step in range(case.start + case.ticks):
        now = step - case.start
        pending: list[PlayerCommand] = []

        def give(player: int, cmd: Command) -> None:
            nonlocal seq
            pending.append(PlayerCommand(player, seq, cmd))  # noqa: B023
            seq += 1

        if step == 0:
            for node_id, target in case.rally.items():
                give(ME, SetRallyPoint(node_id, target))
        for tick, name, dest, bonus in case.moves:
            if tick == now:
                group = state.groups[ids[name]]
                give(group.owner, Move(group.id, dest, planned=bonus > 0, bonus=bonus))
        for tick, node_id, count in case.recruits:
            if tick == now:
                for _ in range(abs(count)):
                    give(ME, Recruit(node_id) if count > 0 else CancelRecruit(node_id))
        for node_id, tick in case.builds.items():
            if tick == now:
                state.nodes[node_id].factory_build = FactoryBuild(
                    owner=ME, since=state.tick, owed=0
                )
        # The garrisons keep the charges of the case until they fight or go.
        for name, _, at, units, charged in case.groups:
            group = state.groups.get(ids[name])
            if (
                group is not None
                and group.fight is None
                and group.units == units
                and group.order is None
                and group.location == AtNode(at)
                and now < 60
            ):
                group.charged = charged
        poor = case.poor[0] <= now < case.poor[1]
        for p in state.players.values():
            p.cp = 20 if poor else 500
        stepped = match.step(pending)
        for result in match.results:
            if isinstance(result.outcome, Reject):
                print(case.name, "rejected at", now, result)
        if match.finished:
            raise SystemExit(f"{case.name}: the match ended")
        for e in stepped:
            if e.kind.startswith(("fight", "recruit", "rally", "node_c", "factory")):
                print(case.name, now, e.kind, dict(e.data))
        if now < 0:
            continue
        events.extend(m.model_dump(mode="json") for m in events_msgs(stepped, ME, KEY))
        snap = snapshot_msg(match.view(ME)).model_dump(mode="json")
        if first is None:
            first = snap
        else:
            diffs.append(diff(last, snap))
        last = snap
    assert first is not None
    return {
        "name": case.name,
        "first": first,
        "diffs": diffs,
        "events": events,
        "rules": RulesetPublic.from_ruleset(match.rules).model_dump(mode="json"),
    }


EAST = set(range(26, 51))
CITIES = {0, 1, 4, 6, 7, 8, 10, 14, 15, 16, 18, 24, 25}
STOCK = {0: 5, 1: 1, 4: 2, 6: 1, 7: 3, 8: 1, 10: 2, 14: 2, 16: 2, 18: 3, 24: 1, 25: 2, 26: 3}
CASES = [
    # Nobody attacks: every state of the queue, each in a city of its own.
    Case(
        name="quiet",
        foe=EAST | {22, 23},
        groups=[
            ("fair", ME, 18, 2, 2),
            ("stone", ME, 14, 3, 3),
            ("farm", ME, 6, 1, 1),
            ("cedar", ME, 10, 2, 2),
            ("wood", ME, 8, 2, 2),
            ("fords", ME, 13, 2, 2),
            ("post", ME, 7, 3, 3),
            ("oak", ME, 16, 4, 4),
            ("cap", ME, 0, 5, 5),
            ("gates", ME, 25, 3, 3),
            ("spruce", ME, 1, 2, 2),
            ("south", FOE, 26, 4, 4),
            ("north", FOE, 23, 3, 3),
        ],
        moves=[(82, "fords", 8, 0), (170, "wood", 4, 0)],
        recruits=[
            (10, 14, 1),
            (10, 18, 3),
            (60, 6, 1),
            (100, 10, 3),
            (116, 10, -1),
            (130, 10, -1),
            (108, 8, 2),
            (150, 7, 2),
            (186, 16, 2),
            (198, 0, 3),
            (199, 25, 3),
            (298, 18, 3),
            (299, 14, 2),
            (300, 0, 2),
            (301, 10, 1),
            (302, 1, 3),
            (303, 7, 2),
        ],
        stock=STOCK,
        barracks=CITIES - {15, 24, 4},
        factories={7, 18},
        builds={16: 180},
        rally={7: 12},
        poor=(206, 216),
        ticks=400,
    ),
    # A planned attack on Oakgrove from Scree while it recruits: the city holds; one unit more is
    # put into the queue during the fight (DEC-25, item 9).
    Case(
        name="held",
        foe=EAST | {21, 22, 23, 24, 25},
        groups=[
            ("oak", ME, 16, 4, 4),
            ("cedar", ME, 10, 3, 3),
            ("a", FOE, 21, 3, 3),
            ("fork", ME, 11, 2, 2),
        ],
        moves=[(-110, "a", 16, 1)],
        recruits=[(22, 16, 2), (60, 16, 1)],
        stock=STOCK | {16: 0},
        barracks=CITIES - {15, 24, 25},
        factories={7, 16},
        ticks=260,
        start=120,
    ),
    # Cedarwood falls to an attack from Eagle Nest: the queue is lost with it (DEC-25, item 10).
    Case(
        name="lost",
        foe=EAST | {15, 20, 21, 22, 23, 24, 25},
        groups=[
            ("cedar", ME, 10, 2, 2),
            ("oak", ME, 16, 4, 4),
            ("a", FOE, 15, 5, 5),
            ("farm", ME, 6, 2, 2),
        ],
        moves=[(-40, "a", 10, 0)],
        recruits=[(18, 10, 3)],
        stock=STOCK | {10: 0},
        barracks=CITIES - {15, 24, 25},
        factories={7},
        ticks=170,
        start=50,
    ),
    # Fairground is attacked from Fords, over the side where the stack stands.
    Case(
        name="side",
        foe=EAST | {12, 13, 17, 21, 22, 23, 24, 25},
        groups=[
            ("fair", ME, 18, 5, 4),
            ("stone", ME, 14, 3, 3),
            ("a", FOE, 13, 4, 4),
            ("south", FOE, 26, 3, 3),
        ],
        moves=[(-15, "a", 18, 0)],
        recruits=[(24, 18, 3)],
        stock=STOCK | {18: 0},
        barracks=CITIES - {15, 24, 25},
        factories={7, 18},
        ticks=230,
        start=50,
    ),
]


def grounds(map_name: str) -> Case:
    """Every city of a map recruits three units, one city a tick after the other."""
    nodes = load_map(ROOT / "maps" / f"{map_name}.json").nodes
    foe = next(n.id for n in nodes if n.capital_of == FOE)
    cities = [n.id for n in nodes if n.kind.value != "province" and n.id != foe]
    return Case(
        name="quiet",
        foe={foe},
        groups=[("foe", FOE, foe, 1, 1), ("own", ME, cities[0], 1, 1)],
        moves=[],
        recruits=[(2 + i, node_id, 3) for i, node_id in enumerate(cities)],
        barracks=set(cities),
        ticks=70,
    )


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    map_name = sys.argv[2] if len(sys.argv) > 2 else "ridge"
    for case in [grounds(map_name)] if len(sys.argv) > 2 else CASES:
        text = json.dumps(play(case, map_name), separators=(",", ":"))
        (out / f"{case.name}.json").write_text(text)
        print(case.name, len(text))


if __name__ == "__main__":
    main()
