"""Writes the fights of the dev scenes ``fight_*`` (#1077): ``apps/client/src/dev/fightFilms.json``.

The cases are those of the accepted mockups (``docs/design/mockups/src/fight-line-up/record.py``,
and the ``FALLEN`` ones of ``docs/design/mockups/src/fallen/record.py``, #1110) and the
reinforcements of ``relief`` below: real ``mvp-7``
matches on the map ``ridge`` played by ``gow_sim``, one snapshot and the events of every tick as
player 0 is sent them, so nothing beyond the fog gets into them. The scenes, the shots and the
tests of the line-ups play them.

To keep the file small only what the map draws of a fight is kept: the charges on the roads and the
counters that change every tick are left out, every film starts as a difference from the first one,
and every tick is a difference from the tick before (``null``: nothing changed but the tick).

Run it after a rule of the fight or the protocol changed (prettier ignores the file)::

    mise exec -- uv run python scripts/fight_films.py
"""

import importlib.util
import json
import sys
from pathlib import Path
from typing import Any, cast

ROOT = Path(__file__).resolve().parents[1]
MOCKUPS = ROOT / "docs" / "design" / "mockups" / "src"
OUT = ROOT / "apps" / "client" / "src" / "dev" / "fightFilms.json"

Json = dict[str, Any]

KINDS = {
    "fight_started",
    "fight_round",
    "fight_ended",
    "fight_group",
    "node_captured",
    "capture_failed",
}
"""The events a film keeps."""

FALLEN = {"both", "beaten"}
"""Both sides lose units; the own attack dies and its place goes back into the fog."""


def recorder(mockup: str) -> Any:
    path = MOCKUPS / mockup / "record.py"
    spec = importlib.util.spec_from_file_location(mockup.replace("-", "_") + "_record", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def relief(rec: Any) -> list[Any]:
    """Groups that come up to a fight already going on, of both sides (ui-style 86)."""
    me, foe = rec.ME, rec.FOE
    return [
        # The own attack on Fairground from Stonebrook: a second group up the same road, a third
        # from Fords, and the enemy's two, from South Pass and Ravine.
        rec.Case(
            name="relief",
            foe_nodes=rec.EAST | {18, 19},
            neutral=set(),
            groups=[
                ("a1", me, 14, 4, 4),
                ("a2", me, 14, 2, 2),
                ("a3", me, 13, 3, 3),
                ("guard", foe, 18, 5, 4),
                ("b1", foe, 26, 3, 3),
                ("b2", foe, 19, 2, 2),
            ],
            orders=[
                (-50, "a1", 18, 0),
                (10, "a2", 18, 0),
                (52, "a3", 18, 1),
                (4, "b1", 18, 0),
                (22, "b2", 18, 0),
            ],
            stock={0: 6, 7: 3, 13: 1, 26: 3, 25: 3},
            barracks={7, 18, 26},
            factories={7},
            ticks=200,
            start=60,
        ),
        # The city falls while a second own group stands at the line: it goes on into the city.
        rec.Case(
            name="late",
            foe_nodes=rec.EAST | {18, 19},
            neutral=set(),
            groups=[("a1", me, 14, 4, 4), ("a2", me, 14, 2, 2), ("guard", foe, 18, 2, 2)],
            orders=[(-50, "a1", 18, 0), (24, "a2", 18, 0)],
            stock={0: 6, 7: 3, 26: 3, 25: 3},
            barracks={7, 18, 26},
            factories={7},
            ticks=140,
            start=60,
        ),
        # The first attack falls while the second stands at the line: it goes on and fights alone.
        rec.Case(
            name="again",
            foe_nodes=rec.EAST | {16, 20, 21, 11, 15},
            neutral=set(),
            groups=[
                ("a1", me, 10, 2, 2),
                ("a2", me, 10, 4, 4),
                ("guard", foe, 16, 4, 4),
                ("b1", foe, 21, 2, 2),
                ("b2", foe, 20, 2, 2),
            ],
            orders=[
                (-60, "a1", 16, 0),
                (22, "a2", 16, 0),
                (2, "b1", 16, 0),
                (18, "b2", 16, 0),
            ],
            stock={0: 6, 7: 3, 10: 3, 24: 3},
            barracks={7, 16, 10},
            factories={7},
            ticks=170,
            start=70,
        ),
        # A meeting on the road from Outpost to Highroad: both sides are reinforced.
        rec.Case(
            name="column",
            foe_nodes=rec.EAST | {12, 11, 13, 17},
            neutral=set(),
            groups=[
                ("a1", me, 7, 3, 3),
                ("a2", me, 7, 3, 3),
                ("b1", foe, 12, 3, 3),
                ("b2", foe, 12, 2, 2),
            ],
            orders=[
                (-20, "a1", 12, 0),
                (-20, "b1", 7, 0),
                (18, "a2", 12, 0),
                (26, "b2", 7, 0),
            ],
            stock={0: 6, 7: 3, 12: 1},
            barracks={7},
            factories={7},
            ticks=170,
            start=30,
        ),
    ]


def apply(old: Any, change: Json) -> Any:
    """The inverse of ``record.diff``."""
    if "=" in change:
        return change["="]
    if "~" in change:
        return {**old, **{k: apply(old[k], v) for k, v in change["~"].items()}}
    items = list(old)
    for k, v in change["#"].items():
        items[int(k)] = apply(items[int(k)], v)
    return items


def lean(snapshot: Json, start: int) -> Json:
    """The snapshot without what changes every tick and no fight shows."""
    view = snapshot["view"]
    nodes: list[Json] = []
    for node in view["nodes"]:
        still = {k: None for k in node if k.startswith("flow_") and node[k] is not None}
        nodes.append({**node, **still, "seen": quiet(node["seen"], start)})
    edges = [
        {**e, "halves": [{**h, "seen": quiet(h["seen"], start)} for h in e["halves"]]}
        for e in view["edges"]
    ]
    me = {**view["me"], "cp_ticks": 0, "capital_ticks": 0}
    lean_view = {**view, "nodes": nodes, "edges": edges, "me": me, "packets": []}
    return {**snapshot, "tick": start, "view": lean_view}


def quiet(seen: Json | None, start: int) -> Json | None:
    """What is seen now is seen "now": its tick runs with the match."""
    return seen if seen is None or seen["level"] == "fog" else {**seen, "tick": start}


def write(
    out: Path, cases: list[tuple[Any, Any]], diff: Any, kinds: set[str], prefix: str = ""
) -> None:
    """Plays the ``cases`` (how and what) and writes them with their events of ``kinds``."""
    base: Json | None = None
    rules: object = None
    films: Json = {}
    for play, case in cases:
        film = cast("Json", play(case))
        start = film["first"]["tick"]
        now = film["first"]
        first = lean(now, start)
        base = first if base is None else base
        rules = film["rules"] if rules is None else rules
        steps: list[object] = []
        last = first
        for change in film["diffs"]:
            now = apply(now, change)
            seen = lean(now, start)
            steps.append(None if seen == last else diff(last, seen))
            last = seen
        films[prefix + case.name] = {
            "first": diff(base, first),
            "steps": steps,
            "events": [e for e in film["events"] if e["kind"] in kinds],
        }
        if film["rules"] != rules:
            films[prefix + case.name]["rules"] = film["rules"]
    text = json.dumps(
        {"map": "ridge", "rules": rules, "base": base, "films": films}, separators=(",", ":")
    )
    out.write_text(text + "\n")
    print(f"{out.relative_to(ROOT)}: {len(text)} bytes")


def main() -> None:
    rec, fallen = recorder("fight-line-up"), recorder("fallen")
    cases = [(rec.play, case) for case in rec.CASES]
    cases += [(fallen.recruit.play, case) for case in fallen.CASES if case.name in FALLEN]
    cases += [(rec.play, case) for case in relief(rec)]
    write(OUT, cases, rec.diff, KINDS)


if __name__ == "__main__":
    main()
