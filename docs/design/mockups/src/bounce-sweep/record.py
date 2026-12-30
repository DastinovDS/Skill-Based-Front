"""Records the films of the mockup ``bounce-sweep.html`` with the real simulation (#1160).

Most of the films are those of ``../bounce-2/record.py``. One is added, with an order given by hand
in the same match: ``big``, twelve units with four charges thrown back at a province. No group of
twelve can march in ``mvp-7`` (the stack limit), so for this film alone every place holds twelve:
it is there for the size of the helmet and the two digits.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``;
``record.py <out dir> big`` records only the added film.
"""

import importlib.util
import json
import sys
from dataclasses import fields, replace
from pathlib import Path
from types import ModuleType

from gow_sim.match import Match
from gow_sim.state import AtNode, Group, Mode

UNITS, CHARGES, GARRISON = 12, 4, 5
AT, LAST = 4885, 5130
OWN, SOURCE, CITY = 0, 25, 33


def sibling() -> ModuleType:
    path = Path(__file__).resolve().parents[1] / "bounce-2" / "record.py"
    spec = importlib.util.spec_from_file_location("bounce_2_record", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def make_room(match: Match) -> None:
    """Every place holds twelve from now on: the match before it is the one of the other films."""
    room = match.rules.capacity.by_kind
    wide = replace(room, **{f.name: UNITS for f in fields(room)})
    object.__setattr__(match.rules.capacity, "by_kind", wide)


def big(first: ModuleType) -> dict[str, dict[str, object]]:
    def reinforce(match: Match, _game: object) -> list[tuple[object, int]]:
        make_room(match)
        state = match.state
        for gid in [g.id for g in state.groups.values() if g.fight is None]:
            at = state.groups[gid].location
            if not isinstance(at, AtNode) or at.node in (SOURCE, CITY):
                del state.groups[gid]
        for node in state.nodes.values():
            node.road_forts.clear()
        state.players[OWN].cp = 1000
        out: list[tuple[object, int]] = []
        for owner, node, units, charged in (
            (1 - OWN, CITY, GARRISON, GARRISON),
            (OWN, SOURCE, UNITS, CHARGES),
        ):
            state.nodes[node].owner = owner
            state.nodes[node].warehouse = 0
            gid = state.new_id()
            state.groups[gid] = Group(gid, owner, units, charged, Mode.ATTACK, AtNode(node))
            if owner == OWN:
                out.append((first.Attack(OWN, SOURCE, CITY, UNITS), gid))
        return out

    first.reinforce = reinforce
    attacks = (first.Attack(OWN, SOURCE, CITY, UNITS),)
    window = (("big", AT + 5, LAST),)
    return first.play(first.Game("ridge", (first.EXPANDER, first.RUSHER), 9, window, attacks, AT))


def main() -> None:
    out = Path(sys.argv[1])
    second = sibling()
    if sys.argv[2:] != ["big"]:
        second.main()
    out.mkdir(parents=True, exist_ok=True)
    for name, film in big(second.first).items():
        (out / f"{name}.json").write_text(json.dumps(film, separators=(",", ":")))


if __name__ == "__main__":
    main()
