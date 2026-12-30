"""Records the films of the mockup ``unit-number.html`` with the real simulation.

- ``<map>.match``: a stretch of a real ``mvp-7`` match of two bots, as player 0 is sent it;
- ``ridge.fight``: the busy front of ``../city-signs/record.py``: groups on roads, a fight;
- ``<map>.cases``: every place of the map with a group in it, own and foreign, one and two digits,
  all charged, some, none, with stores, buildings, walls and groups on the roads: the most crowded
  map there can be. Its groups are set up; what player 0 sees of them the simulation decides.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``. ``record.py <out dir> all`` also
records ``cases`` of the other pool maps and ``read1`` to ``read5``, the same board with other
numbers: for ``measure.mjs`` and the readers, not for the repository.
"""

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

from gow_bots.bots.registry import bot_factory
from gow_protocol.convert import events_msgs, snapshot_msg
from gow_sim.commands import Move, PlayerCommand
from gow_sim.maps import load_map
from gow_sim.match import PLAYERS, Match, Seat
from gow_sim.ruleset import load_ruleset
from gow_sim.state import AtNode, Group, Mode

ROOT = Path(__file__).resolve().parents[5]
KEY = b"unit-number-mockup"
ME, FOE = 0, 1
RULES = ROOT / "rulesets" / "mvp-7.toml"

# Map, the bots, their seed, the first tick kept and how many.
MATCHES = {
    "ridge": ("smart_reactive", "owner_style", 3, 2790, 160),
    "narrows": ("smart_turtle", "smart_rusher", 3, 5540, 160),
}


def sibling() -> ModuleType:
    """The recorder of the city signs: its cases and how a film is packed."""
    path = Path(__file__).resolve().parent.parent / "city-signs" / "record.py"
    spec = importlib.util.spec_from_file_location("city_signs_record", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def seats_of(match: Match, names: tuple[str, str], seed: int) -> list[Seat]:
    return [Seat.build(match, p, bot_factory(names[p]), seed=seed) for p in PLAYERS]


def bot_match(cs: ModuleType, map_name: str) -> dict[str, object]:
    a, b, seed, start, ticks = MATCHES[map_name]
    match = Match(load_map(ROOT / "maps" / f"{map_name}.json"), load_ruleset(RULES), KEY)
    seats = seats_of(match, (a, b), seed)
    snaps: list[object] = []
    events: list[object] = []
    while match.tick < start + ticks and not match.finished:
        stepped = match.step([c for s in seats for c in s.commands()])
        if match.tick < start:
            continue
        events.extend(m.model_dump(mode="json") for m in events_msgs(stepped, ME, KEY))
        snaps.append(snapshot_msg(match.view(ME)).model_dump(mode="json"))
    return cs.packed(f"{map_name}.match", match, snaps, events)


def cases(cs: ModuleType, map_name: str, turn: int) -> dict[str, object]:
    """Every place taken; ``turn`` deals the numbers out differently."""
    mapdef = load_map(ROOT / "maps" / f"{map_name}.json")
    match = Match(mapdef, load_ruleset(RULES), KEY)
    state, rules = match.state, match.rules
    state.tick = 2400
    state.groups.clear()
    capital = {n.capital_of: n.id for n in mapdef.nodes if n.capital_of is not None}
    middle = sum(n.x for n in mapdef.nodes) / len(mapdef.nodes)
    mine_left = mapdef.nodes[capital[ME]].x < middle
    want: dict[int, tuple[int, int]] = {}
    marching: list[tuple[int, int]] = []
    for node in mapdef.nodes:
        i, kind = node.id, node.kind.value
        here = state.nodes[i]
        # Own land with foreign places in it: next to an own group the numbers are seen.
        near = (node.x < middle) == mine_left
        foreign = ((i + turn) % 3 == 0 or not near) and i % 4 != 1
        foe = i == capital[FOE] or (i != capital[ME] and foreign)
        here.owner = FOE if foe else ME
        room = getattr(rules.capacity.by_kind, kind)
        # One and two digits: a city may be over its room (it then says so in figures).
        units = 1 + (i * 5 + turn * 3) % room
        if kind != "province" and (i + turn) % 5 == 0:
            units = 10 + (i + turn) % 4
        charged = (units, (units + 1) // 2, 0, units, max(0, units - 1))[(i * 2 + turn) % 5]
        gid = state.new_id()
        state.groups[gid] = Group(gid, here.owner, units, charged, Mode.ATTACK, AtNode(i))
        want[gid] = (units, charged)
        store = (
            rules.warehouse.province
            if kind == "province"
            else getattr(rules.warehouse.start_by_kind, kind)
        )
        here.warehouse = (i + turn) % (store + 1)
        if kind != "province":
            here.has_barracks = True
            here.factory = here.owner if (i + turn) % 2 == 0 else None
            here.recruit_queue = 2 if (i + turn) % 7 == 3 else 0
        for edge in mapdef.edges:
            # A wall on every third road out of the place.
            if i in (edge.a, edge.b) and (i + edge.id + turn) % 3 == 0:
                here.road_forts[edge.id] = state.tick
        if (i + turn) % 6 == 2 and kind != "capital":
            # A second group sets out from here and is on the road in the frame.
            far = state.new_id()
            state.groups[far] = Group(far, here.owner, 1, 0, Mode.ATTACK, AtNode(i))
            # Set after its order: a big group of merged ones has two digits.
            out = 10 + i % 5 if i % 4 != 0 else 1 + (i + turn) % 3
            want[far] = (out, (0, out, out // 2)[(i // 2) % 3])
            ends = [e.b if e.a == i else e.a for e in mapdef.edges if i in (e.a, e.b)]
            marching.append((far, ends[(i + turn) % len(ends)]))
    stores = {n.id: n.warehouse for n in state.nodes.values()}
    snaps: list[object] = []
    for step in range(14):
        orders = [
            PlayerCommand(state.groups[g].owner, k, Move(g, to, planned=False, bonus=0))
            for k, (g, to) in enumerate(marching if step == 0 else [])
        ]
        for player in state.players.values():
            player.cp = 5000
        match.step(orders)
        for gid, (units, charged) in want.items():
            group = state.groups.get(gid)
            if group is not None and group.fight is None:
                group.units, group.charged = units, charged
        for i, stock in stores.items():
            state.nodes[i].warehouse = stock
        if step >= 12:
            snaps.append(snapshot_msg(match.view(ME)).model_dump(mode="json"))
    return cs.packed(f"{map_name}.cases", match, snaps, [])


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    cs = sibling()
    films = {f"{m}.match": bot_match(cs, m) for m in MATCHES}
    films["ridge.fight"] = cs.play(next(c for c in cs.CASES if c.name == "front"))
    films |= {f"{m}.cases": cases(cs, m, 0) for m in MATCHES}
    if "all" in sys.argv[2:]:
        films |= {f"{m}.cases": cases(cs, m, 0) for m in ("highway", "crossroads")}
        films |= {f"{m}.read{t}": cases(cs, m, t) for m in MATCHES for t in range(1, 6)}
    for name, film in films.items():
        text = json.dumps(film, separators=(",", ":"))
        (out / f"{name}.json").write_text(text)
        print(name, len(text))


if __name__ == "__main__":
    main()
