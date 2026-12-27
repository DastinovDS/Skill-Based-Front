"""Records the fights of the mockup ``node-under-attack.html`` with the real simulation (#1077).

Each case sets up a moment of a ``mvp-7`` match on the pool map ``ridge``, gives the orders of both
players and plays it with ``gow_sim``; what is written is only what player 0 is sent: the wire view
of every tick (as a difference from the tick before) and the wire events. So every fight on the page
follows DEC-24, DEC-32, DEC-40 and DEC-45, and nothing beyond the fog of war gets into it.

Run: ``mise exec -- uv run python docs/design/mockups/src/node-under-attack/record.py <out dir>``
"""

import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

from gow_protocol.convert import events_msgs, snapshot_msg
from gow_protocol.ruleset import RulesetPublic
from gow_sim.commands import Command, Move, PlayerCommand, Reject
from gow_sim.maps import load_map
from gow_sim.match import Match
from gow_sim.ruleset import load_ruleset
from gow_sim.state import AtNode, Group, Mode

ROOT = Path(__file__).resolve().parents[5]
KEY = b"node-under-attack-mockup-1077-00"
ME, FOE = 0, 1


@dataclass
class Case:
    """One moment: who holds what, who stands where, and the orders by tick."""

    name: str
    foe_nodes: set[int]
    neutral: set[int]
    groups: list[tuple[str, int, int, int, int]]
    """Name, owner, node, units, charged."""
    orders: list[tuple[int, str, int, int]]
    """Tick, group name, destination, bonus of a planned order (0: an ordinary one)."""
    stock: dict[int, int]
    barracks: set[int]
    factories: set[int]
    ticks: int
    start: int = 0
    """The first tick kept (what goes before only brings the pieces into place)."""
    start_tick: int = 2400
    held: dict[int, int] = field(default_factory=dict[int, int])
    """The warehouse of an attacked city at the contact.

    A garrison takes a charge a tick from its own warehouse and none in a fight (DEC-24, item H1),
    so a tired garrison beside charges is what a packet that comes in during the fight leaves.
    """
    ids: dict[str, int] = field(default_factory=dict[str, int])


def diff(old: object, new: object) -> object:
    """A structural difference: ``{"=": value}`` a new value, else the changed members by key."""
    if isinstance(old, dict) and isinstance(new, dict) and old.keys() == new.keys():
        out = {k: diff(old[k], new[k]) for k in new if old[k] != new[k]}
        return {"~": out}
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new):
        return {"#": {str(i): diff(old[i], v) for i, v in enumerate(new) if old[i] != v}}
    return {"=": new}


def play(case: Case) -> dict[str, object]:
    mapdef = load_map(ROOT / "maps" / "ridge.json")
    rules = load_ruleset(ROOT / "rulesets" / "mvp-7.toml")
    match = Match(mapdef, rules, KEY)
    state = match.state
    state.tick = case.start_tick - case.start
    state.groups.clear()
    for node in state.nodes.values():
        node.owner = None if node.id in case.neutral else FOE if node.id in case.foe_nodes else ME
        kind = mapdef.nodes[node.id].kind.value
        node.warehouse = case.stock.get(node.id, 0)
        if kind != "capital":
            node.has_barracks = node.id in case.barracks
            node.factory = node.owner if node.id in case.factories else None
    for name, owner, node_id, units, charged in case.groups:
        gid = state.new_id()
        case.ids[name] = gid
        state.groups[gid] = Group(
            id=gid,
            owner=owner,
            units=units,
            charged=charged,
            mode=Mode.ATTACK,
            location=AtNode(node_id),
        )
    held = dict(case.held)
    first: dict[str, object] | None = None
    last: object = None
    diffs: list[object] = []
    events: list[object] = []
    seq = 0
    for step in range(case.start + case.ticks):
        pending: list[PlayerCommand] = []
        for tick, name, dest, bonus in case.orders:
            if tick != step - case.start:
                continue
            group = state.groups[case.ids[name]]
            cmd: Command = Move(group.id, dest, planned=bonus > 0, bonus=bonus)
            pending.append(PlayerCommand(group.owner, seq, cmd))
            seq += 1
        # The garrisons keep the charges of the case until their fight: no supply before it.
        for name, owner, _, units, charged in case.groups:
            group = state.groups.get(case.ids[name])
            if group is None or group.fight is not None or group.units != units:
                continue
            if owner == ME and step < case.start + 60:
                group.charged = charged
        for node_id, charges in case.stock.items():
            if state.nodes[node_id].owner == FOE or step < case.start:
                state.nodes[node_id].warehouse = charges
        for p in state.players.values():
            p.cp = max(p.cp, 300)
        stepped = match.step(pending)
        for e in stepped:
            if e.kind != "fight_started":
                continue
            node_id = e.get("node")
            if isinstance(node_id, int) and node_id in held:
                state.nodes[node_id].warehouse = held.pop(node_id)
        for result in match.results:
            if isinstance(result.outcome, Reject):
                print(case.name, "rejected at", step - case.start, result)
        if match.finished:
            raise SystemExit(f"{case.name}: the match ended")
        for e in stepped:
            if e.kind.startswith("fight"):
                print(case.name, step - case.start, e.kind, dict(e.data))
        if step < case.start:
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


EAST = set(range(22, 51))
CASES = [
    # Fairground: attacked from South Pass with a planned bonus; a reinforcement from Stonebrook; a
    # second attack from Fords; the next planned order comes from Gates, in the fog.
    Case(
        name="city",
        foe_nodes=EAST | {13, 15},
        neutral=set(),
        groups=[
            ("guard", ME, 18, 5, 3),
            ("help", ME, 14, 5, 5),
            ("cap", ME, 0, 3, 3),
            ("west", ME, 12, 3, 2),
            ("wood", ME, 8, 2, 2),
            ("a1", FOE, 26, 5, 5),
            ("a2", FOE, 13, 3, 2),
            ("a3", FOE, 25, 5, 5),
            ("rear", FOE, 27, 2, 2),
        ],
        orders=[
            (-95, "a1", 18, 2),
            (50, "help", 18, 0),
            (150, "a2", 18, 0),
            (84, "a3", 18, 2),
        ],
        stock={0: 6, 7: 3, 12: 1, 14: 2, 8: 3, 4: 1, 26: 3, 25: 3, 13: 1, 3: 1, 9: 1, 19: 1},
        held={18: 2},
        barracks={7, 18, 26},
        factories={7, 18},
        ticks=290,
        start=100,
    ),
    # Three fights within two roads of Oakgrove: the city, the province Sprucewood (106 units away)
    # and the road to Forkway; planned orders of both sides, one from North Pass in the fog.
    Case(
        name="front",
        foe_nodes=EAST | {11, 12, 13, 15, 21},
        neutral=set(),
        groups=[
            ("oak", ME, 16, 5, 2),
            ("spruce", ME, 20, 3, 2),
            ("sortie", ME, 16, 3, 3),
            ("cedar", ME, 10, 4, 4),
            ("farm", ME, 6, 3, 3),
            ("b1", FOE, 21, 3, 3),
            ("b2", FOE, 23, 3, 3),
            ("b3", FOE, 11, 3, 2),
            ("b4", FOE, 24, 3, 3),
            ("b5", FOE, 15, 2, 2),
        ],
        orders=[
            (-110, "b1", 16, 2),
            (-120, "b2", 20, 3),
            (-88, "sortie", 11, 2),
            (-10, "b3", 16, 0),
            (12, "b4", 16, 2),
            (20, "farm", 11, 2),
            (56, "cedar", 16, 0),
            (74, "b5", 10, 2),
        ],
        stock={0: 6, 7: 3, 10: 3, 6: 2, 1: 2, 16: 2, 24: 3, 15: 3, 23: 1, 21: 1, 11: 1},
        held={16: 2},
        barracks={7, 16, 24},
        factories={7, 10},
        ticks=260,
        start=130,
    ),
    # The own capital: mountains (one bonus shot of the defender), attacked from Boundary, then
    # from Pinewood too.
    Case(
        name="capital",
        foe_nodes=EAST | {2, 3, 1, 6, 10, 11, 12, 15, 16, 20, 21},
        neutral=set(),
        groups=[
            ("guard", ME, 0, 7, 4),
            ("outpost", ME, 7, 3, 3),
            ("c1", FOE, 2, 3, 3),
            ("c2", FOE, 3, 3, 3),
            ("c3", FOE, 12, 3, 3),
        ],
        orders=[
            (-45, "c1", 0, 0),
            (-60, "c2", 0, 2),
            (96, "outpost", 0, 0),
            (30, "c3", 7, 1),
        ],
        stock={7: 1, 8: 2, 4: 3, 2: 1, 3: 1, 12: 1},
        held={0: 3},
        barracks={7},
        factories={7},
        ticks=260,
        start=80,
    ),
    # A province falls (Fords) while a fight goes on on the road beside the city Outpost.
    Case(
        name="road",
        foe_nodes=EAST | {12, 11, 15, 16, 20, 21, 17},
        neutral=set(),
        groups=[
            ("r1", ME, 7, 3, 3),
            ("guard", ME, 7, 4, 3),
            ("fords", ME, 13, 2, 2),
            ("wood", ME, 8, 3, 3),
            ("d1", FOE, 12, 3, 3),
            ("d2", FOE, 12, 3, 3),
            ("d3", FOE, 17, 3, 3),
        ],
        orders=[
            (-20, "r1", 12, 0),
            (-84, "d1", 7, 2),
            (-90, "d2", 13, 2),
            (60, "wood", 13, 0),
            (40, "d3", 7, 1),
        ],
        stock={0: 6, 7: 2, 3: 1, 8: 3, 4: 2, 12: 1, 17: 1},
        barracks={7},
        factories={7},
        ticks=250,
        start=110,
    ),
]


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    for case in CASES:
        data = play(case)
        text = json.dumps(data, separators=(",", ":"))
        (out / f"{case.name}.json").write_text(text)
        print(case.name, len(text))


if __name__ == "__main__":
    main()
