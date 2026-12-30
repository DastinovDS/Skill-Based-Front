"""Writes the recruiting cities of the dev scenes ``recruit_*``: ``src/dev/recruitFilms.json``.

The cases are those of the accepted mockup (``docs/design/mockups/src/recruit-at-city/record.py``,
#1084), in the form of ``scripts/fight_films.py``: real ``mvp-7`` matches on the map ``ridge``, one
snapshot and the events of every tick as player 0 is sent them. ``recruit_rally`` is played with
the rally point of DEC-48 switched on, which ``mvp-7`` has not (#1099).

Run it after a rule of recruiting or the protocol changed (prettier ignores the file)::

    mise exec -- uv run python scripts/recruit_films.py
"""

from dataclasses import replace
from typing import Any

from fight_films import KINDS, ROOT, recorder, write

OUT = ROOT / "apps" / "client" / "src" / "dev" / "recruitFilms.json"

RECRUIT = {"recruited", "recruit_queue_lost", "rally_walk_paid", "rally_walk_no_cp"}


def main() -> None:
    rec = recorder("recruit-at-city")
    quiet = rec.CASES[0]
    rally = replace(
        quiet,
        name="rally",
        moves=[],
        recruits=[r for r in quiet.recruits if r[1] == 7],
        builds={},
        ticks=240,
    )

    def walking(case: Any) -> Any:
        load = rec.load_ruleset

        def with_rally(path: Any) -> Any:
            rules = load(path)
            on = replace(rules.recruit, rally_point=True, rally_cost=50)
            return replace(rules, recruit=on)

        rec.load_ruleset = with_rally
        try:
            return rec.play(case)
        finally:
            rec.load_ruleset = load

    cases: list[tuple[Any, Any]] = [(rec.play, replace(c, rally={})) for c in rec.CASES]
    cases.append((walking, rally))
    write(OUT, cases, rec.diff, KINDS | RECRUIT, "recruit_")


if __name__ == "__main__":
    main()
