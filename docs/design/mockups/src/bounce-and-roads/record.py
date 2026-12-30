"""Records the films of the mockup ``bounce-and-roads.html`` with the real simulation (#1160).

Whole ``mvp-7`` matches of two smart bots on the pool maps are played with ``gow_sim``; of each a
few windows are kept, once as player 0 is sent them and once as player 1 is: the wire view of every
tick (as a difference from the tick before) and the wire events. So both sides of one fight can be
shown, each with nothing but what its player may know. ``many`` is a match with attacks added by
hand: four bounces within a second.

Run ``record.py <out dir>`` through ``mise exec -- uv run python``; a film is
``<map>.<name>.<player>.json``.
"""

import json
import sys
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from gow_bots.bots import BOTS
from gow_protocol.convert import events_msgs, snapshot_msg
from gow_protocol.ruleset import RulesetPublic
from gow_sim.commands import Move, PlayerCommand
from gow_sim.maps import PLAYERS, load_map
from gow_sim.match import DECIDE_EVERY, Match
from gow_sim.ruleset import load_ruleset
from gow_sim.state import AtNode, Group, Mode

ROOT = Path(__file__).resolve().parents[5]
KEY = bytes(range(32))
RUSHER, EXPANDER = "smart_rusher", "smart_expander"


@dataclass(frozen=True)
class Attack:
    """An attack added to the match: who, from where to where, units a side."""

    player: int
    source: int
    target: int
    units: int
    delay: int = 0


@dataclass(frozen=True)
class Game:
    map: str
    bots: tuple[str, str]
    seed: int
    windows: tuple[tuple[str, int, int], ...]
    """Name, first and last tick."""
    attacks: tuple[Attack, ...] = field(default=())
    at: int = 0
    """The tick the attacks are given in; from then on the bots are silent."""


GAMES = (
    Game(
        "ridge",
        (EXPANDER, RUSHER),
        9,
        (("quiet", 4885, 5130), ("taken", 3440, 3600), ("unpaid", 5910, 6110)),
    ),
    Game(
        "ridge",
        (EXPANDER, RUSHER),
        9,
        (("many", 4900, 5130),),
        (
            Attack(0, 10, 15, 2),
            Attack(0, 25, 33, 2, 32),
            Attack(1, 34, 29, 2, 20),
            Attack(1, 16, 11, 2, 50),
        ),
        4885,
    ),
    Game("highway", (EXPANDER, RUSHER), 7, (("losses", 5110, 5340),)),
    Game("highway", (RUSHER, EXPANDER), 8, (("dead", 4790, 4960),)),
    Game("narrows", (RUSHER, EXPANDER), 7, (("roads", 4850, 5090),)),
)


def diff(old: object, new: object) -> object:
    """A structural difference: ``{"=": value}`` a new value, else the changed members by key."""
    if isinstance(old, dict) and isinstance(new, dict) and old.keys() == new.keys():
        return {"~": {k: diff(old[k], new[k]) for k in new if old[k] != new[k]}}
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new):
        return {"#": {str(i): diff(old[i], v) for i, v in enumerate(new) if old[i] != v}}
    return {"=": new}


@dataclass
class Reel:
    """A window as one player is sent it."""

    player: int
    first: dict[str, object] | None = None
    last: object = None
    diffs: list[object] = field(default_factory=list[object])
    events: list[object] = field(default_factory=list[object])

    def add(self, match: Match, stepped: list[object]) -> None:
        snap = snapshot_msg(match.view(self.player)).model_dump(mode="json")
        now = snap["tick"]
        # The counters of the own economy are not on the map; what is seen now is seen "now" (0).
        for counter in ("cp_ticks", "capital_ticks"):
            snap["view"]["me"][counter] = 0
        halves = [h for e in snap["view"]["edges"] for h in e["halves"]]
        for place in [*snap["view"]["nodes"], *halves]:
            if place["seen"] is not None and place["seen"]["tick"] == now:
                place["seen"]["tick"] = 0
        if self.first is None:
            self.first = snap
        else:
            self.diffs.append(diff(self.last, snap))
            self.events.extend(
                m.model_dump(mode="json")
                for m in events_msgs(stepped, self.player, KEY)  # type: ignore[arg-type]
            )
        self.last = snap


def reinforce(match: Match, game: Game) -> list[tuple[Attack, int]]:
    """Puts the groups of the added attacks where they start and garrisons where they go."""
    state = match.state
    out: list[tuple[Attack, int]] = []
    ends = {n for a in game.attacks for n in (a.source, a.target)}
    for gid in [g.id for g in state.groups.values() if g.fight is None]:
        at = state.groups[gid].location
        if not isinstance(at, AtNode) or at.node in ends:
            del state.groups[gid]
    for owner in PLAYERS:
        state.players[owner].cp = 1000
    for node in state.nodes.values():
        node.road_forts.clear()
    for a in game.attacks:
        state.nodes[a.source].owner = a.player
        state.nodes[a.target].owner = 1 - a.player
        state.nodes[a.target].warehouse = 0
        for owner, node in ((a.player, a.source), (1 - a.player, a.target)):
            gid = state.new_id()
            state.groups[gid] = Group(gid, owner, a.units, a.units, Mode.ATTACK, AtNode(node))
            if owner == a.player:
                out.append((a, gid))
    return out


def play(game: Game, note: Callable[[str], None] = print) -> dict[str, dict[str, object]]:
    mapdef = load_map(ROOT / "maps" / f"{game.map}.json")
    match = Match(mapdef, load_ruleset(ROOT / "rulesets" / "mvp-7.toml"), KEY)
    bots = [BOTS[n](mapdef, match.rules, seed=game.seed, player=p) for p, n in enumerate(game.bots)]
    reels = {(name, p): Reel(p) for name, _, _ in game.windows for p in PLAYERS}
    added: list[tuple[Attack, int]] = []
    seq = 0
    while match.tick < max(end for _, _, end in game.windows) and not match.finished:
        cmds: list[PlayerCommand] = []
        silent = bool(game.attacks) and match.tick >= game.at
        if silent and not added:
            added = reinforce(match, game)
        for a, gid in added:
            if match.tick == game.at + a.delay:
                cmds.append(
                    PlayerCommand(a.player, seq, Move(gid, a.target, planned=False, bonus=0))
                )
                seq += 1
        if not silent and match.tick % DECIDE_EVERY == 0:
            for p in PLAYERS:
                for cmd in bots[p].decide(match.view(p, reuse=True), match.tick):
                    cmds.append(PlayerCommand(p, seq, match.resolve(p, cmd)))
                    seq += 1
        stepped = match.step(cmds)
        for name, start, end in game.windows:
            if not start <= match.tick <= end:
                continue
            for e in stepped:
                if e.kind in ("fight_started", "fight_ended", "node_captured", "capture_failed"):
                    note(f"{game.map} {name} {match.tick} {e.kind} {dict(e.data)}")
            for p in PLAYERS:
                reels[name, p].add(match, list(stepped))
    rules = RulesetPublic.from_ruleset(match.rules).model_dump(mode="json")
    return {
        f"{game.map}.{name}.{p}": {
            "first": reel.first,
            "diffs": reel.diffs,
            "events": reel.events,
            "rules": rules,
        }
        for (name, p), reel in reels.items()
    }


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        for films in pool.map(play, GAMES):
            for name, film in films.items():
                text = json.dumps(film, separators=(",", ":"))
                (out / f"{name}.json").write_text(text)
                print(name, len(text))


if __name__ == "__main__":
    main()
