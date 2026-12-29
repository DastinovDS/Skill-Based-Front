"""Records the films of the mockup ``capital-danger.html`` with the real simulation (#1089).

A sibling of ``../recruit-at-city/record.py``: moments of a ``mvp-7`` match are set up, the orders
of both players are given and ``gow_sim`` plays them. Only what player 0 is sent is written (the
wire view of every tick, as a difference from the tick before, and the wire events), so the page can
read the danger from nothing but what the player may know.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``; a film is ``<map>.<name>.json``.
``record.py <out dir> <map> ...`` records only a fight in the capital of those maps: a page to look
at the sign in every land, not for the repository.
"""

import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

from gow_protocol.convert import events_msgs, snapshot_msg
from gow_protocol.ruleset import RulesetPublic
from gow_sim.commands import Command, Move, PlayerCommand, Recruit, Reject
from gow_sim.maps import load_map
from gow_sim.match import Match
from gow_sim.ruleset import load_ruleset
from gow_sim.state import AtNode, Group, Mode

ROOT = Path(__file__).resolve().parents[5]
KEY = b"capital-danger-mockup-1089"
ME, FOE = 0, 1
ZERO = 2400


@dataclass
class Case:
    """One film: who holds what, who stands where, the orders by tick."""

    name: str
    foe: set[int]
    groups: list[tuple[str, int, int, int, int]]
    """Name, owner, node, units, charged."""
    moves: list[tuple[int, str, int, int]]
    """Tick, group name, destination, bonus of a planned order (0: an ordinary one)."""
    ticks: int
    map: str = "ridge"
    recruits: list[tuple[int, int, int]] = field(default_factory=list[tuple[int, int, int]])
    """Tick, own node, units put into its queue."""
    stock: dict[int, int] = field(default_factory=dict[int, int])
    barracks: set[int] = field(default_factory=set[int])
    factories: set[int] = field(default_factory=set[int])
    forts: list[tuple[int, int]] = field(default_factory=list[tuple[int, int]])
    """Node and the neighbour its road leads to: a fortification that stands."""
    start: int = 0
    """The first tick kept (what goes before only brings the pieces into place)."""


def diff(old: object, new: object) -> object:
    """A structural difference: ``{"=": value}`` a new value, else the changed members by key."""
    if isinstance(old, dict) and isinstance(new, dict) and old.keys() == new.keys():
        return {"~": {k: diff(old[k], new[k]) for k in new if old[k] != new[k]}}
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new):
        return {"#": {str(i): diff(old[i], v) for i, v in enumerate(new) if old[i] != v}}
    return {"=": new}


def play(case: Case) -> dict[str, object]:
    folder = ROOT / "maps" / ("gen" if case.map.startswith("gen") else "")
    mapdef = load_map(folder / f"{case.map}.json")
    match = Match(mapdef, load_ruleset(ROOT / "rulesets" / "mvp-7.toml"), KEY)
    state = match.state
    state.tick = ZERO - case.start
    state.groups.clear()
    for node in state.nodes.values():
        node.owner = FOE if node.id in case.foe else ME
        node.warehouse = case.stock.get(node.id, 0)
        if mapdef.nodes[node.id].kind.value != "capital":
            node.has_barracks = node.id in case.barracks
            node.factory = node.owner if node.id in case.factories else None
    for node_id, far in case.forts:
        edge = next(e.id for e in mapdef.edges if {e.a, e.b} == {node_id, far})
        state.nodes[node_id].road_forts[edge] = state.tick
    ids: dict[str, int] = {}
    for name, owner, at, units, charged in case.groups:
        ids[name] = state.new_id()
        state.groups[ids[name]] = Group(ids[name], owner, units, charged, Mode.ATTACK, AtNode(at))
    first: dict[str, object] | None = None
    last: object = None
    diffs: list[object] = []
    events: list[object] = []
    seq = 0
    for now in range(-case.start, case.ticks):
        orders: list[tuple[int, Command]] = []
        for tick, name, dest, bonus in case.moves:
            if tick == now:
                group = state.groups[ids[name]]
                move = Move(group.id, dest, planned=bonus > 0, bonus=bonus)
                orders.append((group.owner, move))
        for tick, node_id, count in case.recruits:
            if tick == now:
                orders.extend([(ME, Recruit(node_id))] * count)
        pending = [PlayerCommand(player, seq + i, cmd) for i, (player, cmd) in enumerate(orders)]
        seq += len(pending)
        for player in state.players.values():
            player.cp = 500
        stepped = match.step(pending)
        for result in match.results:
            if isinstance(result.outcome, Reject):
                print(case.name, "rejected at", now, result)
        if match.finished:
            raise SystemExit(f"{case.name}: the match ended at {now}")
        for e in stepped:
            if e.kind in ("fight_started", "fight_ended", "node_captured", "toll_paid"):
                print(case.map, case.name, now, e.kind, dict(e.data))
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
SOUTH = {3, 4, 8, 9, 14, 19}
CITIES = {0, 1, 6, 7, 10, 16, 18, 24, 25}
STOCK = {0: 5, 1: 1, 6: 1, 7: 3, 10: 2, 16: 2, 18: 2, 25: 2}
FRONT = [
    ("post", ME, 7, 3, 3),
    ("road", ME, 12, 2, 2),
    ("fords", ME, 13, 3, 2),
    ("fair", ME, 18, 4, 4),
    ("cedar", ME, 10, 2, 2),
    ("wood", FOE, 8, 3, 3),
    ("stone", FOE, 14, 4, 3),
    ("south", FOE, 26, 3, 3),
]
CASES = [
    # The story: planned orders at the capital and at an ordinary city, given in the same tick.
    Case(
        name="story",
        foe=EAST | SOUTH | {11},
        groups=[
            *FRONT,
            ("cap", ME, 0, 5, 5),
            ("farm", ME, 6, 5, 5),
            ("a", FOE, 3, 5, 5),
            ("b", FOE, 11, 5, 5),
        ],
        moves=[(40, "a", 0, 1), (56, "b", 6, 1)],
        stock=STOCK | {3: 1, 11: 1},
        barracks=CITIES,
        factories={7, 18},
        ticks=330,
    ),
    # The border as full as it gets: the enemy on two sides, forts of both, a full queue, a fight
    # and one more order on its way.
    Case(
        name="busy",
        foe=EAST | SOUTH | {1, 2, 5, 11},
        groups=[
            *FRONT,
            ("cap", ME, 0, 6, 6),
            ("a", FOE, 2, 6, 6),
            ("c", FOE, 3, 4, 4),
        ],
        moves=[(-60, "a", 0, 0), (0, "c", 0, 3)],
        recruits=[(6, 0, 3)],
        stock=STOCK,
        barracks=CITIES,
        factories={7, 18},
        forts=[(0, 2), (0, 3), (2, 0), (3, 0)],
        ticks=150,
        start=70,
    ),
    # The enemy walks up and is met on the road before the capital.
    Case(
        name="road",
        foe=EAST | SOUTH | {11},
        groups=[*FRONT, ("cap", ME, 0, 3, 3), ("out", ME, 0, 3, 3), ("a", FOE, 3, 4, 4)],
        moves=[(10, "a", 0, 0), (30, "out", 3, 0)],
        stock=STOCK,
        barracks=CITIES,
        factories={7, 18},
        ticks=150,
    ),
    # Nobody in the capital, enemy land at its door.
    Case(
        name="empty",
        foe=EAST | SOUTH | {11},
        groups=[*FRONT],
        moves=[],
        stock=STOCK,
        barracks=CITIES,
        factories={7, 18},
        ticks=60,
    ),
]


def land(map_name: str) -> Case:
    """The capital of another map in a fight, the place it came from in the enemy's hands."""
    mapdef = load_map(
        ROOT / "maps" / ("gen" if map_name.startswith("gen") else "") / f"{map_name}.json"
    )
    nodes = mapdef.nodes
    other = next(n for n in nodes if n.capital_of == FOE)
    home = next(n for n in nodes if n.capital_of == ME)
    capital = home.id
    near = sorted(e.b if e.a == capital else e.a for e in mapdef.edges if capital in (e.a, e.b))

    def far(node_id: int, to: int) -> int:
        a, b = nodes[node_id], nodes[to]
        return (a.x - b.x) ** 2 + (a.y - b.y) ** 2

    foe = {n.id for n in nodes if far(n.id, other.id) < far(n.id, home.id)} | {near[-1]}
    return Case(
        name="land",
        map=map_name,
        foe=foe,
        groups=[("cap", ME, capital, 6, 6), ("a", FOE, near[-1], 5, 5)],
        moves=[(-90, "a", capital, 0)],
        stock={capital: 5},
        barracks={capital},
        ticks=150,
        start=100,
    )


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    names = sys.argv[2:]
    lands = [land(name) for name in names or ["narrows", "highway", "gen1-33"]]
    for case in lands if names else [*CASES, *lands]:
        text = json.dumps(play(case), separators=(",", ":"))
        (out / f"{case.map}.{case.name}.json").write_text(text)
        print(case.map, case.name, len(text))


if __name__ == "__main__":
    main()
