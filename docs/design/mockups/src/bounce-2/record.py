"""Records the films of the mockup ``bounce-2.html`` with the real simulation (#1160).

The recorder and most of the films are those of ``../bounce-and-roads/record.py``. Two are added,
with orders given by hand in the same match: ``again`` (a second group attacks the city while the
first one still turns back) and ``orders`` (a bounce beside an own order on its road and an own
planned order for the same city).

Run ``record.py <out dir>`` through ``mise exec -- uv run python``.
"""

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

from gow_sim.commands import Move
from gow_sim.match import Match
from gow_sim.state import AtNode, Group, Mode


def sibling() -> ModuleType:
    path = Path(__file__).resolve().parents[1] / "bounce-and-roads" / "record.py"
    spec = importlib.util.spec_from_file_location("bounce_and_roads_record", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


first = sibling()
KEEP = (
    "ridge.quiet",
    "ridge.taken",
    "ridge.unpaid",
    "ridge.many",
    "highway.losses",
    "highway.dead",
)
AT = 4885
OWN, CITY = 0, 33
# Name, how many units hold the city, last tick, then who goes: from, units, delay, planned bonus.
FILMS = {
    "again": (5, 5130, ((25, 3, 0, 0), (38, 3, 102, 0))),
    "orders": (4, 5110, ((25, 3, 0, 0), (24, 3, 62, 0), (38, 4, 20, 4))),
}


def play(name: str) -> dict[str, dict[str, object]]:
    garrison, last, orders = FILMS[name]

    def reinforce(match: Match, _game: object) -> list[tuple[object, int]]:
        state = match.state
        ends = {CITY, *(o[0] for o in orders)}
        for gid in [g.id for g in state.groups.values() if g.fight is None]:
            at = state.groups[gid].location
            if not isinstance(at, AtNode) or at.node in ends:
                del state.groups[gid]
        for p in first.PLAYERS:
            state.players[p].cp = 1000
        for node in state.nodes.values():
            node.road_forts.clear()
        state.nodes[CITY].owner = 1 - OWN
        state.nodes[CITY].warehouse = 0
        out: list[tuple[object, int]] = []
        for owner, node, units in ((1 - OWN, CITY, garrison), *((OWN, o[0], o[1]) for o in orders)):
            if owner == OWN:
                state.nodes[node].owner = OWN
                state.nodes[node].warehouse = 3
            gid = state.new_id()
            state.groups[gid] = Group(gid, owner, units, units, Mode.ATTACK, AtNode(node))
            if owner == OWN:
                source, _, delay, _ = orders[len(out)]
                out.append((first.Attack(OWN, source, CITY, units, delay), gid))
        return out

    bonus = {o[0]: o[3] for o in orders}
    groups: dict[int, int] = {}

    def move(gid: int, target: int, *, planned: bool, bonus: int) -> Move:
        extra = groups.get(gid, bonus)
        return Move(gid, target, planned=planned or extra > 0, bonus=extra)

    def seated(match: Match, game: object) -> list[tuple[object, int]]:
        out = reinforce(match, game)
        groups.update({gid: bonus[a.source] for a, gid in out})  # type: ignore[attr-defined]
        return out

    first.reinforce = seated
    first.Move = move
    window = ((name, AT + 5, last),)
    attacks = (first.Attack(OWN, orders[0][0], CITY, 1),)
    return first.play(first.Game("ridge", (first.EXPANDER, first.RUSHER), 9, window, attacks, AT))


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    films: dict[str, dict[str, object]] = {}
    for game in first.GAMES:
        films |= {k: v for k, v in first.play(game).items() if k.startswith(KEEP)}
    for name in FILMS:
        films |= play(name)
    for name, film in films.items():
        (out / f"{name}.json").write_text(json.dumps(film, separators=(",", ":")))


if __name__ == "__main__":
    main()
