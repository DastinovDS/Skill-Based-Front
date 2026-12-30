"""Writes the own capital in danger for the dev scenes ``capital_*``: ``src/dev/capitalFilms.json``.

The cases are those of the accepted mockup (``docs/design/mockups/src/capital-danger/record.py``,
#1089), in the form of ``scripts/fight_films.py``: real ``mvp-7`` matches on the map ``ridge``, one
snapshot and the events of every tick as player 0 is sent them.

Run it after a rule of the fight or the protocol changed (prettier ignores the file)::

    mise exec -- uv run python scripts/capital_films.py
"""

from fight_films import KINDS, ROOT, recorder, write

OUT = ROOT / "apps" / "client" / "src" / "dev" / "capitalFilms.json"


def main() -> None:
    rec = recorder("capital-danger")
    write(OUT, [(rec.play, case) for case in rec.CASES], rec.diff, KINDS, "capital_")


if __name__ == "__main__":
    main()
