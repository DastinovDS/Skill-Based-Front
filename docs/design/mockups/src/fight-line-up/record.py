"""Records the fights of the mockup ``fight-line-up.html`` with the real simulation (#1077).

Each case sets up a moment of a ``mvp-7`` match on the pool map ``ridge``, gives the orders of both
players and plays it with ``gow_sim``; what is written is only what player 0 is sent: the wire view
of every tick (as a difference from the tick before) and the wire events. So every fight on the page
follows DEC-24, DEC-32, DEC-40 and DEC-45, and nothing beyond the fog of war gets into it.

Run ``record.py <out dir> [mode.py]`` through ``mise exec -- uv run python``.

The page opens on a proposal for the moment the plains take their charge, "At contact" (its switch
"Plains take the charge"). It is a change of the rules nobody has decided, so its patch of the
simulation is not in the repository: ``mode.py`` is a throwaway module that patches
``gow_sim.systems.combat`` when it is imported and names itself in ``MODE``; the files of its run
are called ``<case>.<MODE>.json``. What the proposal does exactly is written in #1077.
"""

import importlib.util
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
from gow_sim.state import AtNode, Build, FactoryBuild, Group, Mode

ROOT = Path(__file__).resolve().parents[5]
KEY = b"fight-line-up-mockup-1077-round2"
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
    map: str = "ridge"
    """A map of the pool; the mockup itself plays only this one."""
    builds: dict[int, tuple[str, int]] = field(default_factory=dict[int, tuple[str, int]])
    """Node to a paid build of its owner and the tick of the film it was paid in (it takes 100)."""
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
    mapdef = load_map(ROOT / "maps" / f"{case.map}.json")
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
    for node_id, (kind, since) in case.builds.items():
        node = state.nodes[node_id]
        assert node.owner is not None
        if kind == "barracks":
            node.build = Build(owner=node.owner, since=case.start_tick + since, owed=0)
        else:
            node.factory_build = FactoryBuild(
                owner=node.owner, since=case.start_tick + since, owed=0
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
        for name, _, node, units, charged in case.groups:
            group = state.groups.get(case.ids[name])
            if group is None or group.fight is not None or group.units != units:
                continue
            if group.location == AtNode(node) and step < case.start + 60 and group.order is None:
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
    # The story told to the owner: 4 charged against 2 charged on plains (DEC-45, example P4). The
    # city has its barracks and is building its factory, which the capture stops.
    Case(
        name="plains",
        foe_nodes=EAST,
        neutral=set(),
        groups=[("guard", ME, 18, 2, 2), ("a", FOE, 26, 4, 4), ("west", ME, 14, 3, 3)],
        orders=[(-38, "a", 18, 0)],
        stock={0: 6, 7: 3, 14: 2, 8: 3, 4: 1, 26: 3, 25: 3},
        barracks={7, 18, 26},
        factories={7},
        builds={18: ("factory", 0)},
        ticks=150,
        start=50,
    ),
    # Mountains (DEC-32, example 6): the defender has one bonus shot; nobody falls, a bounce.
    Case(
        name="bounce",
        foe_nodes=EAST | {19},
        neutral=set(),
        groups=[("guard", ME, 14, 2, 2), ("a", FOE, 19, 3, 3), ("east", ME, 18, 3, 2)],
        orders=[(-41, "a", 14, 0)],
        stock={0: 6, 7: 3, 8: 2, 4: 1, 26: 3, 25: 3},
        barracks={7, 14, 26},
        factories={7, 14},
        ticks=150,
        start=50,
    ),
    # An own planned attack: 4 charged with three bonus shots against 3 with 2 charged.
    Case(
        name="planned",
        foe_nodes=EAST | {16, 20, 21, 11, 15},
        neutral=set(),
        groups=[("a", ME, 10, 4, 4), ("guard", FOE, 16, 3, 2), ("farm", ME, 6, 2, 2)],
        orders=[(-131, "a", 16, 3)],
        stock={0: 6, 7: 3, 10: 3, 6: 2, 1: 2, 16: 2, 24: 3},
        barracks={7, 16, 10},
        factories={7, 16},
        ticks=190,
        start=140,
    ),
    # The same attack, and the winner is sent back to Cedarwood 0.8 s after it took the city: the
    # next event of the map comes before the end of the fight has been played.
    Case(
        name="onward",
        foe_nodes=EAST | {16, 20, 21, 11, 15},
        neutral=set(),
        groups=[("a", ME, 10, 4, 4), ("guard", FOE, 16, 3, 2), ("farm", ME, 6, 2, 2)],
        orders=[(-131, "a", 16, 3), (133, "a", 10, 0)],
        stock={0: 6, 7: 3, 10: 3, 6: 2, 1: 2, 16: 2, 24: 3},
        barracks={7, 16, 10},
        factories={7, 16},
        ticks=170,
        start=140,
    ),
    # Fairground: attacked from South Pass with a planned bonus; a reinforcement from Stonebrook; a
    # second attack from Fords; the next planned order comes from Gates, in the fog.
    Case(
        name="two",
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
        orders=[(-95, "a1", 18, 2), (50, "help", 18, 0), (92, "a2", 18, 0), (84, "a3", 18, 2)],
        stock={0: 6, 7: 3, 12: 1, 14: 2, 8: 3, 4: 1, 26: 3, 25: 3, 13: 1, 3: 1, 9: 1, 19: 1},
        held={18: 2},
        barracks={7, 18, 26},
        factories={7, 18},
        ticks=300,
        start=100,
    ),
    # The own capital with ten units on mountains, attacked from Boundary and from Pinewood.
    Case(
        name="capital",
        foe_nodes=EAST | {2, 3, 1, 6, 10, 11, 12, 15, 16, 20, 21},
        neutral=set(),
        groups=[
            ("guard", ME, 0, 10, 7),
            ("outpost", ME, 7, 3, 3),
            ("c1", FOE, 2, 3, 3),
            ("c2", FOE, 3, 3, 3),
        ],
        orders=[(-45, "c1", 0, 0), (-60, "c2", 0, 2)],
        stock={7: 1, 8: 2, 4: 3, 2: 1, 3: 1, 12: 1},
        held={0: 3},
        barracks={7},
        factories={7},
        ticks=240,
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
            (-4, "r1", 12, 0),
            (-68, "d1", 7, 2),
            (-74, "d2", 13, 2),
            (76, "wood", 13, 0),
            (56, "d3", 7, 1),
        ],
        stock={0: 6, 7: 2, 3: 1, 8: 3, 4: 2, 12: 1, 17: 1},
        barracks={7},
        factories={7},
        ticks=266,
        start=110,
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
    # A held city: 2 charged against 4 charged; the attack is destroyed. A barracks is being built.
    Case(
        name="held",
        foe_nodes=EAST | {13, 12},
        neutral=set(),
        groups=[("guard", ME, 8, 4, 4), ("a", FOE, 13, 2, 2), ("west", ME, 14, 3, 3)],
        orders=[(-31, "a", 8, 0)],
        stock={0: 6, 7: 3, 14: 2, 4: 1, 13: 1, 26: 3},
        barracks={7, 14},
        factories={7, 8},
        builds={8: ("barracks", 20)},
        ticks=160,
        start=45,
    ),
    # A capture that cannot be paid (DEC-38, item 4): 3 charged against 2 with 1 charged.
    Case(
        name="unpaid",
        foe_nodes=EAST | {10, 11, 15, 16, 20},
        neutral=set(),
        groups=[("a", ME, 6, 3, 3), ("guard", FOE, 10, 2, 1), ("spruce", ME, 1, 2, 2)],
        orders=[(-39, "a", 10, 0)],
        stock={0: 6, 7: 3, 1: 1, 6: 1, 16: 3},
        barracks={7, 10},
        factories={7},
        ticks=140,
        start=50,
    ),
]


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    mode = ""
    if len(sys.argv) > 2:
        spec = importlib.util.spec_from_file_location("mode", sys.argv[2])
        assert spec is not None and spec.loader is not None
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        mode = f".{module.MODE}"
    for case in CASES:
        text = json.dumps(play(case), separators=(",", ":"))
        (out / f"{case.name}{mode}.json").write_text(text)
        print(case.name, len(text))


if __name__ == "__main__":
    main()
