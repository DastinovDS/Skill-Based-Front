"""Records the films of the mockup ``city-signs.html`` with the real simulation (#1107).

A sibling of ``../recruit-at-city/record.py``: moments of a ``mvp-7`` match are set up, the orders
of both players are given and ``gow_sim`` plays them. Only what player 0 is sent is written (the
wire view of every tick, as a difference from the tick before, and the wire events), so the page can
decide what matters from nothing but what the player may know.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``; a film is ``<map>.<name>.json``.
``record.py <out dir> grounds`` records every place of the pool maps empty, half full and full, own,
foreign and nobody's: what ``measure.mjs`` measures, not for the repository.
"""

import json
import sys
from dataclasses import dataclass, field
from itertools import pairwise
from pathlib import Path

from gow_protocol.convert import events_msgs, snapshot_msg
from gow_protocol.ruleset import RulesetPublic
from gow_sim.commands import Command, Move, PlayerCommand, Recruit, Reject
from gow_sim.maps import load_map
from gow_sim.match import Match
from gow_sim.ruleset import load_ruleset
from gow_sim.state import AtNode, Build, FactoryBuild, Group, Mode

ROOT = Path(__file__).resolve().parents[5]
KEY = b"city-signs-mockup"
ME, FOE = 0, 1
ZERO = 2400
POOL = ("ridge", "narrows", "highway", "crossroads")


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
    nobody: set[int] = field(default_factory=set[int])
    recruits: list[tuple[int, int, int]] = field(default_factory=list[tuple[int, int, int]])
    """Tick, own node, units put into its queue."""
    stock: dict[int, int] = field(default_factory=dict[int, int])
    barracks: set[int] = field(default_factory=set[int])
    factories: set[int] = field(default_factory=set[int])
    builds: list[tuple[int, int, str, int]] = field(default_factory=list[tuple[int, int, str, int]])
    """Tick, node, barracks or factory, charges still owed."""
    captured: list[tuple[int, int]] = field(default_factory=list[tuple[int, int]])
    """Tick, own node that counts as taken then: nobody dies in it for the seconds after."""
    start: int = 0
    """The first tick kept (what goes before only brings the pieces into place)."""


def diff(old: object, new: object) -> object:
    """A structural difference: ``{"=": value}`` a new value, else the changed members by key."""
    if isinstance(old, dict) and isinstance(new, dict) and old.keys() == new.keys():
        return {"~": {k: diff(old[k], new[k]) for k in new if old[k] != new[k]}}
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new):
        return {"#": {str(i): diff(old[i], v) for i, v in enumerate(new) if old[i] != v}}
    return {"=": new}


def packed(name: str, match: Match, snaps: list[object], events: list[object]) -> dict[str, object]:
    return {
        "name": name,
        "first": snaps[0],
        "diffs": [diff(a, b) for a, b in pairwise(snaps)],
        "events": events,
        "rules": RulesetPublic.from_ruleset(match.rules).model_dump(mode="json"),
    }


def play(case: Case) -> dict[str, object]:
    mapdef = load_map(ROOT / "maps" / "ridge.json")
    match = Match(mapdef, load_ruleset(ROOT / "rulesets" / "mvp-7.toml"), KEY)
    state = match.state
    state.tick = ZERO - case.start
    state.groups.clear()
    for node in state.nodes.values():
        node.owner = FOE if node.id in case.foe else None if node.id in case.nobody else ME
        node.warehouse = case.stock.get(node.id, 0)
        if mapdef.nodes[node.id].kind.value != "capital":
            node.has_barracks = node.id in case.barracks
            node.factory = node.owner if node.id in case.factories else None
    ids: dict[str, int] = {}
    for name, owner, at, units, charged in case.groups:
        ids[name] = state.new_id()
        state.groups[ids[name]] = Group(ids[name], owner, units, charged, Mode.ATTACK, AtNode(at))
    snaps: list[object] = []
    events: list[object] = []
    seq = 0
    for now in range(-case.start, case.ticks):
        orders: list[tuple[int, Command]] = []
        for tick, name, dest, bonus in case.moves:
            if tick == now:
                group = state.groups[ids[name]]
                orders.append((group.owner, Move(group.id, dest, planned=bonus > 0, bonus=bonus)))
        for tick, node_id, count in case.recruits:
            if tick == now:
                orders.extend([(ME, Recruit(node_id))] * count)
        for tick, node_id, kind, owed in case.builds:
            if tick == now:
                node = state.nodes[node_id]
                assert node.owner is not None
                if kind == "factory":
                    node.factory_build = FactoryBuild(owner=node.owner, since=state.tick, owed=owed)
                else:
                    node.build = Build(owner=node.owner, since=state.tick, owed=owed)
        for tick, node_id in case.captured:
            if tick == now:
                state.nodes[node_id].captured_tick = state.tick
        # The garrisons keep the charges of the case until they fight or go.
        for name, _, at, units, charged in case.groups:
            group = state.groups.get(ids[name])
            if (
                group is not None
                and group.fight is None
                and group.order is None
                and group.units == units
                and group.location == AtNode(at)
            ):
                group.charged = charged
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
            if e.kind.startswith(("fight_s", "fight_e", "node_c", "recruit", "attrition", "unit")):
                print(case.name, now, e.kind, dict(e.data))
        if now < 0:
            continue
        events.extend(m.model_dump(mode="json") for m in events_msgs(stepped, ME, KEY))
        snaps.append(snapshot_msg(match.view(ME)).model_dump(mode="json"))
    return packed(case.name, match, snaps, events)


def grounds(map_name: str) -> dict[str, object]:
    """Every place empty, half full and full, then foreign and nobody's: one snapshot of each."""
    mapdef = load_map(ROOT / "maps" / f"{map_name}.json")
    match = Match(mapdef, load_ruleset(ROOT / "rulesets" / "mvp-7.toml"), KEY)
    state = match.state
    rules = match.rules
    snaps: list[object] = []
    far = next(n.id for n in mapdef.nodes if n.capital_of == FOE)
    state.tick = ZERO
    for phase in ("empty", "half", "full", "foe", "nobody"):
        state.groups.clear()
        match.step([])
        state.groups.clear()
        for node in state.nodes.values():
            kind = mapdef.nodes[node.id].kind.value
            room = getattr(rules.capacity.by_kind, kind)
            store = (
                rules.warehouse.province
                if kind == "province"
                else getattr(rules.warehouse.start_by_kind, kind)
            )
            other = phase in ("foe", "nobody") and node.id % 2 == 1
            node.owner = (
                FOE if node.id == far or (other and phase == "foe") else None if other else ME
            )
            node.has_barracks, node.factory, node.recruit_queue = kind == "capital", None, 0
            part = {"empty": 0, "half": 1, "full": 2}.get(phase, 1)
            node.warehouse = store * part // 2
            units = room * part // 2
            if units > 0 and not other and node.id != far:
                gid = state.new_id()
                state.groups[gid] = Group(gid, ME, units, units, Mode.ATTACK, AtNode(node.id))
        view = snapshot_msg(match.view(ME)).model_dump(mode="json")
        view["tick"] = ZERO + len(snaps)
        snaps.append(view)
    return packed(map_name, match, snaps, [])


EAST = set(range(26, 51))
NORTH = {22, 23, 24, 21, 20}
CITIES = {0, 1, 4, 6, 7, 8, 10, 14, 16, 18, 25, 26, 32}
STOCK = {0: 4, 1: 1, 4: 0, 6: 2, 7: 3, 8: 1, 10: 1, 14: 2, 16: 2, 18: 1, 2: 1, 12: 1, 13: 0, 17: 0}
OWN = [
    ("cap", ME, 0, 6, 6),
    ("farm", ME, 6, 1, 1),
    ("post", ME, 7, 3, 3),
    ("cedar", ME, 10, 4, 4),
    ("fork", ME, 11, 2, 2),
    ("road", ME, 12, 1, 1),
    ("fords", ME, 13, 2, 1),
    ("wood", ME, 8, 2, 2),
    ("stone", ME, 14, 4, 2),
    ("oak", ME, 16, 5, 5),
]
CASES = [
    # A front along the middle of the map: a calm rear, a busy city, the capital, foreign cities.
    Case(
        name="front",
        foe=EAST | NORTH | {25},
        nobody={5, 9, 15},
        groups=[
            *OWN,
            ("fair", ME, 18, 5, 3),
            ("hill", ME, 17, 2, 2),
            ("gates", FOE, 25, 5, 5),
            ("south", FOE, 26, 4, 4),
            ("ne", FOE, 23, 3, 3),
            ("scree", FOE, 21, 3, 3),
            ("scout", FOE, 20, 2, 2),
        ],
        moves=[(30, "south", 18, 2), (120, "scout", 23, 0), (190, "hill", 12, 0)],
        recruits=[(6, 18, 3), (10, 0, 2), (60, 14, 1)],
        stock=STOCK | {26: 3},
        barracks=CITIES,
        factories={7, 16, 25},
        builds=[(4, 18, "factory", 2), (20, 6, "barracks", 0)],
        ticks=330,
        start=40,
    ),
    # Every warning at once: Plowland and the capital over their room, Outpost too, but just taken,
    # Stonebrook cut off and hungry.
    Case(
        name="warn",
        foe=EAST | NORTH | {25, 13, 18, 9, 8},
        groups=[
            *[g for g in OWN if g[0] not in ("cap", "post", "fords", "stone", "wood")],
            ("cap", ME, 0, 14, 14),
            ("post", ME, 7, 13, 13),
            ("stone", ME, 14, 4, 3),
            ("plow", ME, 4, 10, 7),
            ("a", FOE, 13, 4, 4),
            ("b", FOE, 18, 5, 5),
        ],
        moves=[],
        stock=STOCK | {14: 1, 4: 2},
        barracks=CITIES,
        factories={7, 16},
        captured=[(-4, 7)],
        ticks=140,
        start=60,
    ),
]


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    films = (
        {f"{m}.grounds": grounds(m) for m in POOL}
        if "grounds" in sys.argv[2:]
        else {f"ridge.{c.name}": play(c) for c in CASES}
    )
    for name, film in films.items():
        text = json.dumps(film, separators=(",", ":"))
        (out / f"{name}.json").write_text(text)
        print(name, len(text))


if __name__ == "__main__":
    main()
