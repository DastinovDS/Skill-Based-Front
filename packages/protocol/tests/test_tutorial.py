"""The chapter files of the tutorial (#806, ``gow_protocol.tutorial``) and the ``tutorial``
message."""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, Final

import pytest
from pydantic import ValidationError

from gow_protocol.codec import decode_server, encode
from gow_protocol.messages import TutorialMsg
from gow_protocol.schema import protocol_json_schema
from gow_protocol.tutorial import (
    CHAPTER_IDS,
    Chapter,
    ChapterError,
    chapter_paths,
    check_chapter,
    check_chapters,
    dump_chapter,
    load_chapter,
)
from gow_sim.maps import load_map
from gow_sim.ruleset import load_ruleset

ROOT: Final = Path(__file__).resolve().parents[3]
CHAPTERS_DIR: Final = ROOT / "tutorial" / "chapters"
CAP: Final = load_ruleset(ROOT / "rulesets" / "mvp-7.toml").cp.cap


def chapters() -> list[Chapter]:
    return [load_chapter(path) for path in chapter_paths(CHAPTERS_DIR)]


def raw(chapter_id: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((CHAPTERS_DIR / f"{chapter_id}.json").read_text())
    return data


def test_every_chapter_file_fits_its_map_and_the_chapters_before_it() -> None:
    loaded = chapters()
    assert tuple(c.id for c in loaded) == CHAPTER_IDS
    assert sorted(p.name for p in CHAPTERS_DIR.glob("*.json")) == sorted(
        f"{i}.json" for i in CHAPTER_IDS
    )
    check_chapters(loaded)
    for chapter in loaded:
        check_chapter(chapter, load_map(ROOT / "maps" / "tutorial" / f"{chapter.map}.json"), CAP)


def test_the_hud_of_section_4_9() -> None:
    by_id = {c.id: c for c in chapters()}
    assert by_id["units"].ui == ()
    assert by_id["units"].ui_after() == ("terrainMode",)
    attack = by_id["attack"].ui_after()
    assert "clock" not in attack and {"planned", "vp"} <= set(attack)  # the clock is IV's own
    advanced = set(by_id["defence"].ui_after())
    assert {"terrainMarks", "alerts", "fort"} <= advanced
    for chapter_id in ("group-orders", "supply-distribution"):
        assert set(by_id[chapter_id].ui) == advanced


def test_a_file_round_trips() -> None:
    for chapter in chapters():
        assert Chapter.model_validate_json(dump_chapter(chapter)) == chapter


type Change = Callable[[dict[str, Any]], object]

BROKEN: Final[list[tuple[Change, str]]] = [
    (lambda d: d["beats"][1].update(pause="continue"), "a UI beat"),
    (lambda d: d["beats"][1].update(clock=600), "a UI beat"),
    (lambda d: d["beats"][1].update(on={"ui": "menu"}), "select"),
    (lambda d: d["beats"][0].update(lasts=20), "only a text beside the running game"),
    (lambda d: d["beats"][1].update(until={"start": True}), "only a text beside the running game"),
    (
        lambda d: d["beats"][2].update(pause=None, until={"continued": "1"}),
        "until is an event, an order or a view fact",
    ),
    (lambda d: d["beats"][0].update(still=3), "still goes with a stop"),
    (lambda d: d["beats"][0]["mark"][0].update(click=4), "click"),
    (
        lambda d: d.update(always=[{"set_stance": {}, "max": 1}]),
        "always-allowed command has no max",
    ),
    (
        lambda d: [d["beats"][i].update(clock=100) for i in (2, 3)],
        "at most one beat starts the chapter's clock",
    ),
    (lambda d: d.update(cp_ticks_start=-1), "cp_ticks_start"),
    (lambda d: d["beats"][3]["on"].update(event="node_captured"), "a trigger"),
    (lambda d: d["beats"][3]["on"].update(start=True), "exactly one of"),
    (lambda d: d["beats"][3]["on"].update(continued="9"), "continued names no beat"),
    (lambda d: d["beats"][0].update(extra=1), "extra"),
    (lambda d: d.update(cp_start="full"), "cp_start"),
    (lambda d: d["beats"][0]["on"].update(after=5), "after goes with a trigger the server fires"),
    (lambda d: d["beats"][1]["on"].update(after=5), "after goes with a trigger the server fires"),
    (lambda d: d["goal"]["all"][0].update(after=5), "a goal condition has no after"),
    (lambda d: d["beats"][3].update(focus=30), "a focus beat is no card"),
    (
        lambda d: d["beats"].insert(0, {"id": "0W", "on": {"start": True}, "focus": 5}),
        "the first beat",
    ),
    (lambda d: d["beats"][0]["mark"].append({"capacity": "Ashford", "node": "Ashford"}), "a mark"),
    (
        lambda d: d["opponent"].append({"at": 3, "move": {"from": "a", "to": "b", "bonus": 1}}),
        "planned move",
    ),
]


@pytest.mark.parametrize(("change", "message"), BROKEN)
def test_a_broken_file_is_refused(change: Change, message: str) -> None:
    data = raw("units")
    change(data)
    with pytest.raises(ValidationError, match=message):
        Chapter.model_validate_json(json.dumps(data))


def test_names_and_roads_are_checked_against_the_map() -> None:
    mapdef = load_map(ROOT / "maps" / "tutorial" / "tut-move.json")
    data = raw("units")
    data["beats"][0]["mark"] = [{"node": "Atlantis"}]
    with pytest.raises(ChapterError, match="Atlantis"):
        check_chapter(Chapter.model_validate_json(json.dumps(data)), mapdef, CAP)
    data = raw("units")
    data["beats"][0]["mark"] = [{"road": ["Highhold", "Fordham"]}]
    with pytest.raises(ChapterError, match="no road"):
        check_chapter(Chapter.model_validate_json(json.dumps(data)), mapdef, CAP)
    data = raw("units")
    data["cp_start"] = CAP + 1
    with pytest.raises(ChapterError, match="over the cap"):
        check_chapter(Chapter.model_validate_json(json.dumps(data)), mapdef, CAP)


def test_a_chapter_must_start_with_the_hud_before_it() -> None:
    loaded = chapters()
    loaded[1] = loaded[1].model_copy(update={"ui": ()})
    with pytest.raises(ChapterError, match="economy: ui"):
        check_chapters(loaded)


def test_the_tutorial_message_and_the_schema() -> None:
    msg = TutorialMsg(
        chapter="attack",
        beat="10",
        ended=False,
        paused=True,
        used=(),
        done=False,
        tick=469,
        clock_end=1069,
        by_clock=False,
    )
    assert decode_server(encode(msg)) == msg
    with pytest.raises(ValidationError):
        TutorialMsg.model_validate(
            {
                "type": "tutorial",
                "chapter": "nope",
                "beat": "1",
                "ended": False,
                "paused": False,
                "used": [],
                "done": False,
                "tick": 0,
                "clock_end": None,
                "by_clock": False,
            }
        )
    defs = protocol_json_schema()["$defs"]
    assert {"Chapter", "TutorialMsg", "Trigger", "Beat"} <= set(defs)
    # a field with a default may be left out of a file: not required in the TypeScript type
    assert "required" not in defs["Mark"] or "ring" not in defs["Mark"]["required"]


def test_a_mark_and_a_subject_are_checked_against_the_map() -> None:
    mapdef = load_map(ROOT / "maps" / "tutorial" / "tut-move.json")
    for change, message in (
        ({"subject": [{"fight": "Atlantis"}]}, "Atlantis"),
        ({"mark": [{"order": ["Highhold", "Fordham"]}]}, "no road"),
        ({"areas": [{"word": "plains", "nodes": ["Atlantis"]}]}, "Atlantis"),
    ):
        data = raw("units")
        data["beats"][0].update(change)
        with pytest.raises(ChapterError, match=message):
            check_chapter(Chapter.model_validate_json(json.dumps(data)), mapdef, CAP)


MAIN: Final = ("units", "economy", "building", "attack", "defence")


def test_the_tables_of_the_chapters_one_to_five() -> None:
    """#1092, ``docs/design/tutorial.md``, sections 4.1 to 4.5: how many cards, which of them stop
    the game and which stand beside it."""
    by_id = {c.id: c for c in chapters()}
    kinds = {None: ".", "continue": "s", "action": "a"}
    table = {
        "units": "a.sassas",  # I.2 is the client's: the first click of the same order
        "economy": "s.s..a",
        "building": "asa.asa",
        "attack": "assss.a.ssa",
        "defence": ".ssaas",
    }
    for chapter_id, want in table.items():
        beats = by_id[chapter_id].beats
        assert "".join(kinds[b.pause] for b in beats) == want, chapter_id
        assert [b.id for b in beats] == [str(n) for n in range(1, len(beats) + 1)]
        for beat in beats:
            # Every text beside the running game says when it goes.
            ends = beat.until is not None or beat.lasts is not None
            assert ends == (beat.pause is None and not beat.client_only), (chapter_id, beat.id)
            assert beat.focus is None and not beat.with_goal


def test_an_order_of_several_clicks_marks_each_of_them() -> None:
    for chapter in chapters():
        if chapter.id not in MAIN:
            continue
        for beat in chapter.beats:
            clicks = {m.click for m in beat.mark if m.click is not None}
            assert clicks == set(range(1, len(clicks) + 1)), (chapter.id, beat.id)
            assert not clicks or beat.pause == "action"


def test_what_the_chapters_leave_open() -> None:
    """#1054: the CP progress at the start of II, the clock of IV and the stance after III."""
    by_id = {c.id: c for c in chapters()}
    assert by_id["economy"].cp_ticks_start == 70
    clocks = [(b.id, b.clock) for b in by_id["attack"].beats if b.clock is not None]
    assert clocks == [("10", 600)]
    for chapter_id in ("units", "economy", "building"):
        assert by_id[chapter_id].always == ()
    for chapter_id in CHAPTER_IDS[3:]:
        (entry,) = by_id[chapter_id].always
        assert entry.set_stance is not None and entry.set_stance.stance is None
    allow = by_id["building"].beats[-1].allow
    assert allow is not None and allow[0].set_stance is not None
    assert allow[0].set_stance.stance is None  # any stance ends III
    assert by_id["group-orders"].number == 1 and by_id["supply-distribution"].number == 2


def test_the_cuts_of_the_attention_review() -> None:
    """#1075: no card comments on Advanced 1's fight. The gaps in its ids are the cut beats."""
    group = next(c for c in chapters() if c.id == "group-orders")
    assert [b.id for b in group.beats] == ["1", "2", "3", "5"]
    assert not any(b.on.event == "fight_started" for b in group.beats)
