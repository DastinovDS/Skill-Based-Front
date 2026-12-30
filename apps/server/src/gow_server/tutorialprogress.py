"""The tutorial progress of an account (#806, ``docs/design/tutorial.md``, section 7.8).

The progress belongs to the player, a guest included, and lives in ``players.tutorial`` (one JSON
document, ``NULL``: nothing done yet). Two writers, so a client cannot claim a chapter:

- ``mark_done``: the server, when a chapter match reaches its goal (``MatchLifecycle.on_end``);
- ``PUT /api/me/tutorial`` (``gow_server.tutorialmatch``): the flags of the interface only
  (``TutorialFlags``).

Plain functions over a session, no I/O of their own: callable from a thread.
"""

from typing import Any, Final, Literal, cast

from pydantic import BaseModel, ConfigDict, Field, StrictBool, ValidationError
from sqlalchemy.orm import Session

from gow_protocol.tutorial import CHAPTER_IDS, ChapterId
from gow_server.models import Player

type HintId = Literal["H1", "H2", "H3", "H4", "H6", "H7", "H8", "H9"]
HINT_IDS: Final[tuple[HintId, ...]] = ("H1", "H2", "H3", "H4", "H6", "H7", "H8", "H9")
"""The hints of a match (section 5); H5 left with the rally point (#1099)."""

MATCH_ID: Final = r"^[0-9]{1,18}$"
"""A match id on the wire: the decimal row id."""


class TutorialProgress(BaseModel):
    """The whole progress, as stored and as ``GET /api/me/tutorial`` answers."""

    model_config = ConfigDict(extra="forbid")

    done: list[ChapterId] = Field(default_factory=list[ChapterId])
    """The chapters whose goal was reached at least once, in the order of the chapter select."""
    offer_off: bool = False
    """"Don't show again" was ticked on the entry popup."""
    first_match: bool = False
    """The first match was played: the tutorial counts as finished."""
    first_match_id: str | None = None
    """The first match while it runs (a reload returns to it with its hints)."""
    hints: list[HintId] = Field(default_factory=list[HintId])
    """The hints already shown (``HINT_IDS``)."""
    hints_off: bool = False


class TutorialFlags(BaseModel):
    """What a client may write: the flags of the interface. Replaces them as a whole."""

    model_config = ConfigDict(extra="forbid")

    offer_off: StrictBool
    first_match: StrictBool
    first_match_id: str | None = Field(default=None, pattern=MATCH_ID)
    hints: list[HintId] = Field(max_length=len(HINT_IDS))
    hints_off: StrictBool


def _ordered(done: set[ChapterId]) -> list[ChapterId]:
    return [c for c in CHAPTER_IDS if c in done]


def _known_hints(hints: list[HintId]) -> list[HintId]:
    return [h for h in HINT_IDS if h in hints]


def _without_unknown_ids(document: dict[str, Any]) -> dict[str, Any]:
    """``document`` without the chapter and hint ids that no longer exist (the rest is kept)."""
    out = dict(document)
    for key, known in (("done", CHAPTER_IDS), ("hints", HINT_IDS)):
        values: object = out.get(key)
        if isinstance(values, list):
            out[key] = [v for v in cast("list[object]", values) if v in known]
    return out


def read(player: Player) -> TutorialProgress:
    """The progress of ``player``; a missing or unreadable document is the empty progress.

    A chapter or a hint that was removed from the game is left out, so the rest of what the player
    has done survives (#1099).
    """
    if player.tutorial is None:
        return TutorialProgress()
    try:
        return TutorialProgress.model_validate(_without_unknown_ids(player.tutorial))
    except ValidationError:  # never block the player
        return TutorialProgress()


def _store(player: Player, progress: TutorialProgress) -> None:
    player.tutorial = progress.model_dump(mode="json")


def write_flags(session: Session, player: Player, flags: TutorialFlags) -> TutorialProgress:
    """Replace the flags; the chapters done stay as they are. Commits."""
    current = read(player)
    progress = TutorialProgress(
        done=current.done,
        offer_off=flags.offer_off,
        first_match=flags.first_match,
        first_match_id=flags.first_match_id,
        hints=_known_hints(flags.hints),
        hints_off=flags.hints_off,
    )
    _store(player, progress)
    session.commit()
    return progress


def mark_done(session: Session, player_id: int, chapter: ChapterId) -> None:
    """The goal of ``chapter`` was reached by ``player_id``. Commits."""
    player = session.get(Player, player_id)
    if player is None:
        return
    current = read(player)
    if chapter in current.done:
        return
    current.done = _ordered({*current.done, chapter})
    _store(player, current)
    session.commit()
