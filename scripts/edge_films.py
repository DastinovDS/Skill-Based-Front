"""Writes the threatened cities of the dev scenes ``edge_*``: ``src/dev/edgeFilms.json``.

The cases are those of the accepted mockup (``docs/design/mockups/src/edge-signs/record.py``,
#1100), in the form of ``scripts/fight_films.py``: real ``mvp-7`` matches on the map ``ridge``, one
snapshot and the events of every tick as player 0 is sent them. The scenes, the shots and the tests
of the signs at the screen edge play them.

Run it after a rule of the fight or the protocol changed (prettier ignores the file)::

    mise exec -- uv run python scripts/edge_films.py
"""

from fight_films import KINDS, ROOT, recorder, write

OUT = ROOT / "apps" / "client" / "src" / "dev" / "edgeFilms.json"

CASES = {"war", "flood"}
"""Every side of the screen at once; five cities on one side within twenty seconds."""


def main() -> None:
    rec = recorder("edge-signs")
    cases = [(rec.play, case) for case in rec.CASES if case.name in CASES]
    write(OUT, cases, rec.diff, KINDS, "edge_")


if __name__ == "__main__":
    main()
