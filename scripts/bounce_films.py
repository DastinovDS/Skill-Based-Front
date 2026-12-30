"""Writes the ways home of the dev scenes ``bounce_*``: ``src/dev/bounceFilms.json``.

Attacks of both sides that are thrown back and walk home (#1160, ui-style 98.3), in the form of
``scripts/fight_films.py``: real ``mvp-7`` matches, one snapshot and the events of every tick as
player 0 is sent them. ``bounce_ways``: on ``ridge`` a short road (33 ticks), a usual one (59, the
enemy's) and a long one (100). ``bounce_longest``: on ``highway`` the longest road of the pool maps
(163) twice, by either side, and a short one (40).

Run it after a rule of the fight or the protocol changed (prettier ignores the file)::

    mise exec -- uv run python scripts/bounce_films.py
"""

from typing import Any

from fight_films import KINDS, ROOT, recorder, write

OUT = ROOT / "apps" / "client" / "src" / "dev" / "bounceFilms.json"


def cases(rec: Any) -> list[Any]:
    me, foe = rec.ME, rec.FOE
    return [
        # Home from Sprucewood to Oakgrove, Stonebrook to Fairground, North Trail to Eagle Nest.
        rec.Case(
            name="ways",
            foe_nodes=rec.EAST | {18, 19, 20, 21},
            neutral=set(),
            groups=[
                ("short", me, 16, 3, 2),
                ("short guard", foe, 20, 3, 2),
                ("usual", foe, 18, 3, 3),
                ("usual guard", me, 14, 2, 2),
                ("long", me, 15, 3, 3),
                ("long guard", foe, 23, 2, 2),
            ],
            orders=[(-57, "short", 20, 0), (-103, "usual", 14, 0), (-144, "long", 23, 0)],
            stock={0: 6, 7: 3, 26: 3, 25: 3},
            barracks={7, 16, 26},
            factories={7},
            ticks=150,
            start=150,
        ),
        # From Birch Copse home to Rise; the enemy from Little Grove to Knoll; from Market to Bridge.
        rec.Case(
            name="longest",
            map="highway",
            foe_nodes=set(range(24, 49)) - {35},
            neutral=set(),
            groups=[
                ("own", me, 21, 3, 2),
                ("own guard", foe, 25, 3, 2),
                ("enemy", foe, 27, 3, 2),
                ("enemy guard", me, 23, 3, 2),
                ("near", me, 6, 3, 2),
                ("near guard", foe, 24, 3, 3),
            ],
            orders=[(-187, "own", 25, 0), (-187, "enemy", 23, 0), (-64, "near", 24, 0)],
            stock={0: 6, 48: 6},
            barracks={3, 24},
            factories={3},
            ticks=200,
            start=195,
        ),
    ]


def main() -> None:
    rec = recorder("fight-line-up")
    write(OUT, [(rec.play, case) for case in cases(rec)], rec.diff, KINDS, "bounce_")


if __name__ == "__main__":
    main()
