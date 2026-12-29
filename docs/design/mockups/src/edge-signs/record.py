"""Records the films of the mockup ``edge-signs.html`` with the real simulation (#1100).

A sibling of ``../capital-danger/record.py``: moments of a ``mvp-7`` match are set up, the orders
of both players are given and ``gow_sim`` plays them. Only what player 0 is sent is written (the
wire view of every tick, as a difference from the tick before, and the wire events), so the page can
read what happens at a city from nothing but what the player may know.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``; a film is ``<map>.<name>.json``.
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
KEY = b"edge-signs-mockup-1100"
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


CITIES = {n.id for n in load_map(ROOT / "maps" / "ridge.json").nodes if n.kind.value != "province"}
STOCK = {n: 2 for n in sorted(CITIES)} | {0: 5, 50: 5}
HOME = [
    ("cap", ME, 0, 5, 5),
    ("outpost", ME, 7, 3, 3),
    ("oak", ME, 16, 4, 4),
    ("hill", ME, 17, 2, 2),
    ("north", ME, 24, 2, 2),
    ("gates", ME, 25, 5, 5),
    ("market", ME, 32, 3, 3),
    ("south", ME, 26, 3, 2),
    ("fair", ME, 18, 4, 4),
    ("ash", ME, 34, 3, 3),
    ("foot", ME, 33, 2, 2),
    ("ferry", ME, 37, 2, 1),
]
CASES = [
    # One city far to the right, from the plan to its loss.
    Case(
        name="story",
        foe={50, 48, 47, 46, 49, 45},
        groups=[*HOME, ("cordon", ME, 43, 3, 3), ("a", FOE, 50, 6, 6)],
        moves=[(12, "a", 43, 2), (40, "foot", 38, 0)],
        stock=STOCK | {43: 0},
        barracks=CITIES,
        factories={7, 25},
        ticks=420,
    ),
    # Everything at once: three places on the right and above, one below, the capital on the left.
    Case(
        name="war",
        foe={50, 48, 47, 45, 31, 22, 5, 19, 3},
        groups=[
            *HOME,
            ("cordon", ME, 43, 5, 5),
            ("a", FOE, 50, 6, 6),
            ("hamlet", ME, 44, 2, 2),
            ("b", FOE, 48, 4, 4),
            ("c", FOE, 45, 3, 3),
            ("eagle", ME, 15, 3, 3),
            ("d", FOE, 22, 4, 4),
            ("granite", ME, 36, 4, 4),
            ("e", FOE, 31, 5, 5),
            ("stone", ME, 14, 5, 5),
            ("f", FOE, 19, 5, 5),
            ("g", FOE, 3, 5, 5),
            ("h", FOE, 5, 3, 3),
        ],
        moves=[
            (10, "a", 43, 1),
            (20, "f", 14, 1),
            (40, "e", 36, 0),
            (30, "g", 0, 1),
            (60, "d", 15, 3),
            (70, "b", 44, 3),
            (90, "h", 1, 1),
            (118, "c", 49, 0),
        ],
        stock=STOCK | {19: 1, 3: 1, 5: 1, 22: 3, 45: 1, 48: 3, 31: 1},
        barracks=CITIES,
        factories={7, 25},
        ticks=420,
    ),
    # One side after another: five cities far to the right within twenty seconds.
    Case(
        name="flood",
        foe={50, 48, 47, 45, 41},
        groups=[
            *HOME,
            ("cordon", ME, 43, 5, 5),
            ("a", FOE, 50, 6, 6),
            ("hamlet", ME, 44, 3, 3),
            ("b", FOE, 48, 3, 3),
            ("acres", ME, 46, 4, 4),
            ("c", FOE, 41, 3, 3),
            ("thicket", ME, 42, 3, 3),
            ("d", FOE, 47, 3, 3),
            ("firdale", ME, 49, 2, 2),
            ("e", FOE, 45, 3, 3),
        ],
        moves=[
            (10, "a", 43, 2),
            (30, "b", 44, 2),
            (60, "c", 46, 2),
            (100, "d", 42, 2),
            (140, "e", 49, 0),
        ],
        stock=STOCK | {41: 1, 45: 1, 47: 1, 48: 1},
        barracks=CITIES,
        factories={7, 25},
        ticks=420,
    ),
]


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    for case in CASES:
        text = json.dumps(play(case), separators=(",", ":"))
        (out / f"{case.map}.{case.name}.json").write_text(text)
        print(case.map, case.name, len(text))


if __name__ == "__main__":
    main()
