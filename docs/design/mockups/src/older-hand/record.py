"""Records the film of the mockup ``older-hand.html`` with the real simulation (#1207).

One moment of a ``mvp-7`` match on ``ridge``, set up by hand and played by ``gow_sim`` with the
recorder of ``../city-signs/record.py``: enemy groups of every kind on the roads (exact numbers, a
range, no numbers, charged and spent), some of them just out of the fog, memories of enemies in the
fog, a planned order, a group order and queues. Only what player 0 is sent is written.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``.
"""

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

from gow_sim.commands import Command, GroupMove, Move


def sibling() -> ModuleType:
    path = Path(__file__).resolve().parents[1] / "city-signs" / "record.py"
    spec = importlib.util.spec_from_file_location("city_signs_record", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


cs = sibling()
ME, FOE = cs.ME, cs.FOE
TOGETHER = -1
"""The bonus that marks an order as the one of the two groups that go together."""

CASE = cs.Case(
    name="march",
    foe=set(range(22, 51)) | {15, 21, 28},
    nobody={20, 5},
    groups=[
        ("cap", ME, 0, 6, 6),
        ("farm", ME, 6, 1, 1),
        ("post", ME, 7, 3, 3),
        ("cedar", ME, 10, 4, 4),
        ("fork", ME, 11, 2, 2),
        ("road", ME, 12, 4, 3),
        ("fords", ME, 13, 2, 1),
        ("stone", ME, 14, 4, 2),
        ("oak", ME, 16, 5, 5),
        ("hill", ME, 17, 3, 3),
        ("fair", ME, 18, 5, 4),
        ("ravine", ME, 19, 2, 2),
        # Looks at North Pass from Scree and goes home: what it saw stays as a memory.
        ("scout", ME, 21, 1, 1),
        ("gates", FOE, 25, 3, 3),
        ("gates2", FOE, 38, 4, 0),
        ("south", FOE, 26, 4, 3),
        ("pass", FOE, 24, 3, 2),
        ("trail", FOE, 23, 4, 4),
        ("low", FOE, 27, 3, 0),
        ("nest", FOE, 15, 2, 2),
        ("market", FOE, 32, 4, 4),
        ("ash", FOE, 34, 3, 3),
    ],
    moves=[
        (-96, "scout", 16, 0),
        (-10, "gates", 17, 0),
        (-14, "south", 18, 0),
        (5, "pass", 21, 0),
        (-15, "low", 19, 0),
        (-18, "trail", 20, 0),
        (-24, "nest", 10, 0),
        (-10, "ash", 26, 0),
        (-12, "market", 24, 0),
        (-40, "gates2", 25, 0),
        (8, "fork", 6, TOGETHER),
        (8, "oak", 6, TOGETHER),
        (4, "stone", 18, 0),
        (-20, "cedar", 15, 2),
    ],
    recruits=[(2, 18, 2)],
    stock={0: 4, 1: 1, 6: 2, 7: 3, 8: 1, 10: 3, 14: 2, 16: 2, 18: 1, 2: 1, 12: 1, 25: 2, 24: 1},
    barracks={0, 1, 4, 6, 7, 8, 10, 14, 16, 18, 24, 25, 26, 32},
    factories={7, 16, 25},
    ticks=150,
    start=100,
)


def order(group: int, dest: int, planned: bool, bonus: int) -> Command:
    """The recorder's ``Move``; the second of two marked ``TOGETHER`` orders both as one group."""
    if bonus != TOGETHER:
        return Move(group, dest, planned=planned, bonus=bonus)
    first = pair.setdefault(dest, group)
    return Move(group, dest) if first == group else GroupMove((first, group), dest)


pair: dict[int, int] = {}
cs.Move = order


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    text = json.dumps(cs.play(CASE), separators=(",", ":"))
    (out / "ridge.march.json").write_text(text)
    print("ridge.march", len(text))


if __name__ == "__main__":
    main()
