"""Writes the fights of the dev scenes ``fight_*`` (#1077): ``apps/client/src/dev/fightFilms.json``.

The cases are those of the accepted mockups (``docs/design/mockups/src/fight-line-up/record.py``,
and the ``FALLEN`` ones of ``docs/design/mockups/src/fallen/record.py``, #1110): real ``mvp-7``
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
    write(OUT, cases, rec.diff, KINDS)


if __name__ == "__main__":
    main()
