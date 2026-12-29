"""Records the films of the mockup ``fallen.html`` with the real simulation (#1110).

The moments are set up here, ``../recruit-at-city/record.py`` plays them with ``gow_sim`` under
``mvp-7`` on ``ridge`` and writes only what player 0 is sent. The films ``front`` (three fights) and
``road`` (fights on a road and twice in one province) are those of ``../fight-line-up/record.py``.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``.
"""

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

HERE = Path(__file__).resolve().parent


def sibling(name: str) -> ModuleType:
    """The recorder of another mockup."""
    spec = importlib.util.spec_from_file_location(
        name.replace("-", "_"), HERE.parent / name / "record.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


recruit = sibling("recruit-at-city")
line_up = sibling("fight-line-up")
Case, ME, FOE = recruit.Case, recruit.ME, recruit.FOE
EAST = set(range(22, 51))
STOCK = {0: 5, 1: 1, 4: 2, 6: 1, 7: 3, 8: 1, 14: 2, 18: 3, 26: 3}
CITIES = {0, 1, 4, 6, 7, 8, 10, 14, 16, 18, 24, 25}

CASES = [
    # Both sides lose: Cedarwood is held by a reinforcement that comes in over its own fallen.
    # The city recruits, so its stack stands beside them.
    Case(
        name="both",
        foe=EAST | {15, 20, 21},
        groups=[
            ("guard", ME, 10, 3, 1),
            ("help", ME, 6, 4, 4),
            ("a", FOE, 15, 4, 4),
            ("oak", ME, 16, 3, 3),
        ],
        moves=[(-25, "a", 10, 0), (74, "help", 10, 0)],
        recruits=[(40, 10, 3)],
        stock={0: 5, 7: 3, 14: 2, 18: 3, 26: 3},
        barracks=CITIES,
        factories={7},
        ticks=260,
        start=50,
    ),
    # Oakgrove is taken by the own player.
    Case(
        name="taken",
        foe=EAST | {15, 16, 20, 21},
        groups=[
            ("a", ME, 10, 6, 6),
            ("guard", FOE, 16, 4, 1),
            ("farm", ME, 6, 2, 2),
        ],
        moves=[(-30, "a", 16, 0)],
        recruits=[],
        stock=STOCK | {16: 0},
        barracks=CITIES,
        factories={7, 16},
        ticks=250,
        start=50,
    ),
    # Cedarwood is lost.
    Case(
        name="lost",
        foe=EAST | {15, 20, 21},
        groups=[
            ("guard", ME, 10, 3, 1),
            ("a", FOE, 15, 5, 5),
            ("farm", ME, 6, 2, 2),
            ("oak", ME, 16, 4, 4),
        ],
        moves=[(-25, "a", 10, 0)],
        recruits=[],
        stock=STOCK,
        barracks=CITIES,
        factories={7},
        ticks=230,
        start=50,
    ),
    # The own attack on Oakgrove dies to the last unit: the place goes back into the fog.
    Case(
        name="beaten",
        foe=EAST | {15, 16, 20, 21},
        groups=[
            ("a", ME, 10, 3, 1),
            ("guard", FOE, 16, 4, 4),
            ("farm", ME, 6, 2, 2),
        ],
        moves=[(-30, "a", 16, 0)],
        recruits=[],
        stock=STOCK | {16: 0},
        barracks=CITIES,
        factories={7, 16},
        ticks=230,
        start=50,
    ),
    # The own capital, ten against ten.
    Case(
        name="ten",
        foe=EAST | {2, 3, 6, 7, 8, 1, 10, 11, 12, 13, 15, 16, 20, 21},
        groups=[
            ("guard", ME, 0, 10, 6),
            ("c1", FOE, 2, 3, 1),
            ("c2", FOE, 3, 3, 0),
            ("c3", FOE, 7, 4, 4),
        ],
        moves=[(-75, "c1", 0, 0), (-60, "c2", 0, 0), (25, "c3", 0, 0)],
        recruits=[],
        stock={7: 1, 8: 2, 4: 3},
        barracks={7},
        factories={7},
        ticks=420,
        start=90,
    ),
    # Two attacks on Cedarwood, the second when the first is hardly over.
    Case(
        name="again",
        foe=EAST | {15, 16, 20, 21},
        groups=[
            ("guard", ME, 10, 5, 5),
            ("a", FOE, 15, 3, 1),
            ("b", FOE, 16, 3, 1),
            ("farm", ME, 6, 2, 2),
        ],
        moves=[(-25, "a", 10, 0), (100, "b", 10, 0)],
        recruits=[],
        stock=STOCK,
        barracks=CITIES,
        factories={7},
        ticks=290,
        start=50,
    ),
]


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    films = [(c.name, recruit.play, c) for c in CASES]
    films += [(c.name, line_up.play, c) for c in line_up.CASES if c.name in {"front", "road"}]
    for name, play, case in films:
        text = json.dumps(play(case), separators=(",", ":"))
        (out / f"{name}.json").write_text(text)
        print(name, len(text))


if __name__ == "__main__":
    main()
