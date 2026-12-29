"""DEC-51 (#1103): the own capital always sees the enemy on its land.

Expected values come from mechanics.md, section 10, block DEC-51: the rule (items 1 to 6), the
worked examples 1 to 6 and the edge cases; the figure is that of DEC-33, the toll that of DEC-43,
item D9. Every example is played for both players on the line M0 - X2 - Y3 - E1 (plains, border
points 500): the capital of player 0 is the end ``a`` of its road, that of player 1 the end ``b``.
"""

import copy
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import NamedTuple

import pytest

from gow_sim.commands import CancelOrder, Move, PlayerCommand, Reject, RejectCode, validate
from gow_sim.maps import PLAYERS, MapDef, load_map
from gow_sim.match import SIM_VERSION, Controller, Match
from gow_sim.ruleset import (
    Ruleset,
    RulesetError,
    load_ruleset,
    parse_ruleset,
    ruleset_hash,
    to_canonical,
)
from gow_sim.state import (
    AtNode,
    Detail,
    Event,
    GameState,
    Group,
    Mode,
    OnEdge,
    Sighting,
    initial_state,
)
from gow_sim.systems.vision import compute_vision, half_node, vision
from gow_sim.view import EnemyGroupView, HalfView, PlayerView, project

TESTS_DIR = Path(__file__).resolve().parent
ROOT = TESTS_DIR.parents[2]
RULESETS = ROOT / "rulesets"
KEY = bytes(range(32))
E, R, P, F = Detail.EXACT, Detail.RANGE, Detail.PRESENCE, Detail.FOG
ATTACK = (Mode.ATTACK,)
TICK = 10
ON = load_ruleset(RULESETS / "mvp-7.toml")
OFF = replace(ON, vision=replace(ON.vision, capital_land=False))

type MakeMap = Callable[..., MapDef]


class Side(NamedTuple):
    """One player on the line: its capital M, the neighbour X, the road M-X."""

    me: int
    m: int
    x: int
    road: int

    @property
    def half(self) -> int:
        """The index of the half of M in ``EdgeView.halves``."""
        return 0 if self.me == 0 else 1

    def pos(self, from_x: int) -> int:
        """``pos`` (from the end ``a``) of a group ``from_x`` thousandths away from X."""
        return 1000 - from_x if self.me == 0 else from_x


SIDES = (Side(0, 0, 2, 0), Side(1, 1, 3, 2))
both = pytest.mark.parametrize("s", SIDES, ids=("player0", "player1"))


def _state(
    make: MakeMap, terrains: str = "pppp", owners: dict[int, int] | None = None
) -> GameState:
    state = initial_state(make(terrains, [(0, 2), (2, 3), (3, 1)], owners), ON)
    state.tick = TICK
    return state


def _group(
    state: GameState, owner: int, location: AtNode | OnEdge, units: int = 4, charged: int = 3
) -> Group:
    gid = state.new_id()
    state.groups[gid] = Group(gid, owner, units, charged, Mode.ATTACK, location)
    return state.groups[gid]


def _enemy_from_x(state: GameState, s: Side, progress: int, *, back: bool = False) -> Group:
    return _group(state, 1 - s.me, OnEdge(s.road, s.x, progress, back=back))


def _view(state: GameState, s: Side, rules: Ruleset = ON) -> PlayerView:
    return project(state, rules, s.me, KEY)


def _shown(f: EnemyGroupView) -> tuple[object, ...]:
    return (f.pos, f.toward_b, f.detail, f.mode, f.units, f.charged, f.units_range)


def _only_the_land_of_the_capital(view: PlayerView, s: Side) -> None:
    """Item 2: no source, no level of a neighbour, no half but that of M."""
    assert [n.detail for n in view.nodes] == [P if n == s.m else F for n in range(4)]
    assert [e.detail for e in view.edges] == [F, F, F]
    shown = [(e.id, i) for e in view.edges for i, h in enumerate(e.halves) if h.detail is not F]
    assert shown == [(s.road, s.half)]
    assert view.edges[s.road].halves[s.half].detail is P


# The worked examples ---------------------------------------------------------------------------


@both
@pytest.mark.parametrize("progress", [0, 400, 499])
def test_example_1_before_the_border_point_nothing(
    make_fog_map: MakeMap, s: Side, progress: int
) -> None:
    state = _state(make_fog_map)
    _enemy_from_x(state, s, progress)
    view = _view(state, s)
    assert view.edges[s.road].enemy_groups == ()
    assert view.edges[s.road].halves[s.half].seen == Sighting(TICK, P, (), None, None)
    assert view.edges[s.road].halves[1 - s.half] == HalfView(F, None)
    _only_the_land_of_the_capital(view, s)


@both
@pytest.mark.parametrize("progress", [500, 700, 999])
def test_example_2_past_the_border_point_a_figure_without_numbers(
    make_fog_map: MakeMap, s: Side, progress: int
) -> None:
    state = _state(make_fog_map)
    _enemy_from_x(state, s, progress)
    view = _view(state, s)
    (figure,) = view.edges[s.road].enemy_groups
    toward_b = s.me == 1
    assert _shown(figure) == (s.pos(progress), toward_b, P, Mode.ATTACK, None, None, None)
    assert view.edges[s.road].halves[s.half].seen == Sighting(TICK, P, ATTACK, None, None)
    _only_the_land_of_the_capital(view, s)


@both
@pytest.mark.parametrize(
    ("capital", "level", "numbers"),
    [("p", E, (4, 3, None)), ("f", R, (None, None, (3, 5))), ("m", P, (None, None, None))],
)
def test_example_3_a_better_level_from_a_source_stays(
    make_fog_map: MakeMap, s: Side, capital: str, level: Detail, numbers: tuple[object, ...]
) -> None:
    """An own group in the neighbour X (plains): M by the DEC-21 table, as with the flag off."""
    state = _state(make_fog_map, capital * 2 + "pp")
    _enemy_from_x(state, s, 500)
    _group(state, s.me, AtNode(s.x), 1, 1)
    view = _view(state, s)
    (figure,) = view.edges[s.road].enemy_groups
    assert (figure.detail, (figure.units, figure.charged, figure.units_range)) == (level, numbers)
    assert view == _view(state, s, OFF)


@both
def test_example_4_the_neighbour_is_not_opened(make_fog_map: MakeMap, s: Side) -> None:
    """The enemy city X with a garrison, a stock and a fortification of its own on the road: only
    the ownership is known."""
    state = _state(make_fog_map, owners={s.x: 1 - s.me})
    empty = _view(state, s)
    _group(state, 1 - s.me, AtNode(s.x))
    state.nodes[s.x].warehouse = 3
    state.nodes[s.x].road_forts[s.road] = 0
    view = _view(state, s)
    assert view == empty
    assert (view.nodes[s.x].detail, view.nodes[s.x].seen) == (F, None)
    assert view.nodes[s.x].warehouse is None
    assert view.edges[s.road].forts == ()
    _only_the_land_of_the_capital(view, s)


@both
def test_example_5_another_own_city_sees_nothing(make_fog_map: MakeMap, s: Side) -> None:
    """X is mine, not the capital: nothing on its road to the other neighbour (item 3)."""
    state = _state(make_fog_map, owners={s.x: s.me})
    far = 5 - s.x  # the other middle city
    _group(state, 1 - s.me, OnEdge(1, far, 700))  # in the half of X, toward X
    view = _view(state, s)
    assert view.edges[1].enemy_groups == ()
    assert [h.detail for h in view.edges[1].halves] == [F, F]
    assert view.edges[s.road].halves[1 - s.half].detail is F  # the half of X toward M
    assert view == _view(_without_groups(state), s)


def _without_groups(state: GameState) -> GameState:
    """``state`` without any group."""
    other = initial_state(state.map, ON)
    other.tick = state.tick
    return other


@both
def test_example_6_the_flag_is_off(make_fog_map: MakeMap, s: Side) -> None:
    state = _state(make_fog_map)
    enemy = _enemy_from_x(state, s, 700)
    view = _view(state, s, OFF)
    assert view.edges[s.road].enemy_groups == ()
    assert [h.detail for h in view.edges[s.road].halves] == [F, F]
    enemy.location = AtNode(s.m)
    assert _view(state, s, OFF).nodes[s.m].seen == Sighting(TICK, P, ATTACK, None, None)


# The rest of the block -------------------------------------------------------------------------


@both
def test_the_capital_is_no_source(make_fog_map: MakeMap, s: Side) -> None:
    levels = compute_vision(_state(make_fog_map), ON, s.me)
    assert not any(levels.sources) and not any(levels.stands)
    assert levels.zones == tuple(P if n == s.m else F for n in range(4))
    assert levels.edges == (F, F, F)


@both
def test_only_the_own_capital(make_fog_map: MakeMap, s: Side) -> None:
    """The land of the enemy capital stays in the fog, and so does a lost own capital."""
    state = _state(make_fog_map)
    other = SIDES[1 - s.me]
    _group(state, other.me, OnEdge(other.road, other.m, 100))  # leaves its capital
    assert _view(state, s).edges[other.road].enemy_groups == ()
    state.nodes[s.m].owner = 1 - s.me
    assert set(compute_vision(state, ON, s.me).zones) == {F}


@both
def test_an_enemy_going_away_is_seen_up_to_the_border_point(make_fog_map: MakeMap, s: Side) -> None:
    """A turned back group (DEC-33: at the border point it is in the half it goes to)."""
    state = _state(make_fog_map)
    enemy = _enemy_from_x(state, s, 501, back=True)
    (figure,) = _view(state, s).edges[s.road].enemy_groups
    assert (figure.pos, figure.toward_b) == (s.pos(501), s.me == 0)
    enemy.location = OnEdge(s.road, s.x, 500, back=True)
    assert _view(state, s).edges[s.road].enemy_groups == ()


@both
def test_the_numbers_and_the_order_of_the_figure_are_not_in_the_view(
    make_fog_map: MakeMap, s: Side
) -> None:
    state = _state(make_fog_map)
    enemy = _enemy_from_x(state, s, 700)
    before = _view(state, s)
    enemy.units, enemy.charged = 9, 0
    assert _view(state, s) == before


@both
def test_the_id_is_kept_in_sight_and_new_after_the_fog(make_fog_map: MakeMap, s: Side) -> None:
    """DEC-33, detail 5: no id links the two visits; the internal id is never shown."""
    state = _state(make_fog_map)
    enemy = _enemy_from_x(state, s, 400)
    ids: list[int | None] = []
    for progress in (400, 500, 600, 400, 500):
        state.tick += 1
        enemy.location = OnEdge(s.road, s.x, progress)
        vision(state, ON)
        shown = _view(state, s).edges[s.road].enemy_groups
        ids.append(shown[0].id if shown else None)
    first, second = ids[1], ids[4]
    assert ids == [None, first, first, None, second]
    assert first != second and enemy.id not in ids


@both
def test_no_last_seen_on_the_land_of_the_capital(make_fog_map: MakeMap, s: Side) -> None:
    """The memory of the half is refreshed every tick; the half of X never enters it."""
    state = _state(make_fog_map)
    enemy = _enemy_from_x(state, s, 700)
    vision(state, ON)
    memory = state.vision_memory[s.me]
    assert memory.halves == {(s.road, s.m): Sighting(TICK, P, ATTACK, None, None)}
    state.tick += 1
    enemy.location = OnEdge(s.road, s.x, 400)
    vision(state, ON)
    assert memory.halves == {(s.road, s.m): Sighting(TICK + 1, P, (), None, None)}
    assert set(memory.nodes) == {s.m}


@both
def test_the_reject_code_for_a_seen_group(make_fog_map: MakeMap, s: Side) -> None:
    state = _state(make_fog_map)
    enemy = _enemy_from_x(state, s, 700)
    assert validate(state, ON, s.me, CancelOrder(enemy.id)) == Reject(RejectCode.NOT_OWNER)
    enemy.location = OnEdge(s.road, s.x, 400)
    hidden = Reject(RejectCode.NOT_FOUND_OR_HIDDEN)
    assert validate(state, ON, s.me, CancelOrder(enemy.id)) == hidden


# The toll of a fortification of the capital ----------------------------------------------------

DEC41 = load_map(TESTS_DIR / "maps" / "dec41.json")
K, A, ROAD_KA = 0, 1, 0


def _toll(player: int, rules: Ruleset) -> list[Event]:
    """The capital of ``player`` with a built fortification on the road to A, no group of
    ``player`` on the map; an enemy group 6/6 goes from A to the capital: the toll events."""
    nodes, edges = DEC41.mirror_nodes, DEC41.mirror_edges
    k, a, road = (K, A, ROAD_KA) if player == 0 else (nodes[K], nodes[A], edges[ROAD_KA])
    match = Match(DEC41, rules, KEY)
    state = match.state
    state.groups.clear()
    state.nodes[a].owner = 1 - player
    state.nodes[k].road_forts[road] = 0
    enemy = _group(state, 1 - player, AtNode(a), 6, 6)
    events = match.step([PlayerCommand(1 - player, 0, Move(enemy.id, k))])
    while isinstance(enemy.location, AtNode) or half_node(DEC41, enemy.location) != k:
        events += match.step()
        assert match.tick < 60
    return [e for e in events if e.kind in ("toll_paid", "toll_taken")]


@pytest.mark.parametrize("player", PLAYERS)
def test_the_toll_is_told_to_the_owner_of_the_capital(player: int) -> None:
    """DEC-43, D9 with the half in sight: no id of the enemy group."""
    k, road = (K, ROAD_KA) if player == 0 else (DEC41.mirror_nodes[K], DEC41.mirror_edges[ROAD_KA])
    paid, taken = _toll(player, ON)
    assert (paid.kind, paid.get("player"), paid.get("charges")) == ("toll_paid", 1 - player, 2)
    assert taken.kind == "toll_taken" and taken.tick == paid.tick
    assert dict(taken.data) == {"player": player, "node": k, "edge": road, "charges": 2}


@pytest.mark.parametrize("player", PLAYERS)
def test_without_the_flag_only_the_payer_is_told(player: int) -> None:
    assert [e.kind for e in _toll(player, OFF)] == ["toll_paid"]


# Whole matches ---------------------------------------------------------------------------------


def _bare_capital(state: GameState, me: int) -> GameState:
    """A copy of ``state`` where the capital of ``me`` has no source of vision: its groups in the
    capital, in the neighbours and on the roads between them are gone (those in a fight stay), and
    one enemy group is on every road of the capital, at a place that changes with the tick."""
    bare = copy.deepcopy(state)
    mapdef = state.map
    m = mapdef.capital(me)
    near = {m, *(mapdef.edges[e].other(m) for e in mapdef.incident[m])}
    for gid in sorted(state.groups):
        g = state.groups[gid]
        loc = g.location
        at = loc.node if isinstance(loc, AtNode) else half_node(mapdef, loc)
        if g.owner == me and g.fight is None and at in near:
            del bare.groups[gid]
    for i, e in enumerate(mapdef.incident[m]):
        place = OnEdge(e, mapdef.edges[e].other(m), (state.tick * 7 + 331 * i) % 1000)
        _group(bare, 1 - me, place, 1 + state.tick % 9, 0)
    return bare


def _without_the_land(view: PlayerView, state: GameState, me: int) -> PlayerView:
    """``view`` with the halves of the own capital put back into the fog."""
    mapdef = state.map
    m = mapdef.capital(me)
    memory = state.vision_memory[me].halves
    edges = list(view.edges)
    for e in mapdef.incident[m]:
        edef, edge = mapdef.edges[e], edges[e]
        to_m = 1 if m == edef.b else -1
        at_m = [  # past the border point, or on it and going to M (DEC-33)
            f
            for f in edge.enemy_groups
            if (f.pos - edef.border_permille) * to_m > 0
            or (f.pos == edef.border_permille and f.toward_b == (m == edef.b))
        ]
        halves = [
            HalfView(F, memory.get((e, m))) if n == m else h
            for n, h in zip((edef.a, edef.b), edge.halves, strict=True)
        ]
        edges[e] = replace(
            edge,
            halves=(halves[0], halves[1]),
            enemy_groups=tuple(f for f in edge.enemy_groups if f not in at_m),
        )
    return replace(view, edges=tuple(edges))


@pytest.mark.parametrize(
    "path",
    [
        ROOT / "maps" / "narrows.json",
        ROOT / "maps" / "crossroads.json",
        TESTS_DIR / "maps" / "dec41.json",
    ],
    ids=lambda p: p.stem,
)
def test_the_flag_changes_nothing_but_the_land_of_the_capital(
    path: Path, expand_bot: Callable[[MapDef, Ruleset], Controller]
) -> None:
    """The states of a match of two bots, projected with the flag on and off. With a source at the
    capital or next to it the views are equal; without one (``_bare_capital``) they differ only in
    the halves of the capital, which are at ``PRESENCE`` and without numbers."""
    mapdef = load_map(path)
    match = Match(mapdef, ON, KEY)
    bots = [expand_bot(mapdef, match.rules) for _ in PLAYERS]
    on, off = match.rules, replace(match.rules, vision=OFF.vision)
    seqs = [0, 0]
    opened, figures = [0, 0], [0, 0]
    while not match.finished and match.tick < 1500:
        batch: list[PlayerCommand] = []
        for p in PLAYERS:
            if match.tick % 5:
                continue
            m = mapdef.capital(p)
            view = match.view(p)
            if compute_vision(match.state, off, p).zones[m] is not F:
                assert view == project(match.state, off, p, KEY), (match.tick, p)
            bare = _bare_capital(match.state, p)
            if compute_vision(bare, off, p).zones[m] is F:
                opened[p] += 1
                seen, before = project(bare, on, p, KEY), project(bare, off, p, KEY)
                assert _without_the_land(seen, bare, p) == before, (match.tick, p)
                for e in mapdef.incident[m]:
                    land = seen.edges[e].halves[0 if mapdef.edges[e].a == m else 1]
                    assert land.detail is P and land.seen is not None
                    assert land.seen.enemy_units is land.seen.enemy_charged is None
                    assert land.seen.enemy_range is None
                    new = set(seen.edges[e].enemy_groups) - set(before.edges[e].enemy_groups)
                    figures[p] += len(new)
                    assert all(f.detail is P for f in new)
                    assert all((f.units, f.charged, f.units_range) == (None,) * 3 for f in new)
            for cmd in bots[p].decide(view, match.tick):
                batch.append(PlayerCommand(p, seqs[p], match.resolve(p, cmd)))
                seqs[p] += 1
        match.step(batch)
    assert min(opened) > 20 and min(figures) > 20


def test_the_rush_on_an_empty_capital_is_seen_in_the_mirror() -> None:
    """``narrows``, the case of the decision: an empty capital, no own group next to it. The enemy
    shows from the border point of the last road until it takes the capital; the view of player 1
    under the mirrored attack is the mirror of the view of player 0, tick by tick."""
    mapdef = load_map(ROOT / "maps" / "narrows.json")
    nodes, edges = mapdef.mirror_nodes, mapdef.mirror_edges
    m, x, road = 0, 2, 0
    seen: dict[int, list[tuple[object, ...]]] = {}
    for me in PLAYERS:
        mm, xx, rr = (m, x, road) if me == 0 else (nodes[m], nodes[x], edges[road])
        match = Match(mapdef, ON, KEY)
        state = match.state
        state.groups.clear()
        state.nodes[xx].owner = 1 - me
        enemy = _group(state, 1 - me, AtNode(xx), 3, 3)
        match.step([PlayerCommand(1 - me, 0, Move(enemy.id, mm))])
        rows: list[tuple[object, ...]] = []
        while not match.finished:
            view = match.view(me)
            figures = [f for e in view.edges for f in e.enemy_groups]
            assert view.edges[rr].enemy_groups == tuple(figures)
            loc = enemy.location
            on_land = isinstance(loc, OnEdge) and half_node(mapdef, loc) == mm
            assert len(figures) == int(on_land), match.tick
            assert all((f.units, f.charged, f.units_range) == (None,) * 3 for f in figures)
            rows.append(
                (
                    match.tick,
                    [loc.progress for _ in figures if isinstance(loc, OnEdge)],
                    [f.pos if mapdef.edges[rr].a == mm else 1000 - f.pos for f in figures],
                )
            )
            match.step()
        assert match.outcome is not None and match.outcome.winner == 1 - me
        seen[me] = rows
    assert seen[0] == seen[1]
    assert sum(bool(row[1]) for row in seen[0]) > 20  # over 2 s of warning


# The ruleset -----------------------------------------------------------------------------------


def test_the_key_is_on_in_the_played_rulesets() -> None:
    assert ON.vision.capital_land
    assert load_ruleset(RULESETS / "test-short.toml").vision.capital_land
    for name in ("mvp-5", "mvp-6"):
        assert not load_ruleset(RULESETS / f"{name}.toml").vision.capital_land, name


def test_an_absent_key_means_off_and_is_not_hashed() -> None:
    data = to_canonical(OFF)
    section = data["vision"]
    assert isinstance(section, dict) and "capital_land" not in section
    assert parse_ruleset(data) == OFF
    # The hash mvp-7 had before the key (rulesets/archive/), so older replays keep their rules. It
    # still had the rally point then (switched off later, #1099).
    then = replace(OFF, recruit=replace(OFF.recruit, rally_point=True, rally_cost=50))
    archived = [p for p in (RULESETS / "archive").glob("*.toml") if p.stem == ruleset_hash(then)]
    assert len(archived) == 1 and ruleset_hash(ON) != ruleset_hash(OFF)


def test_the_key_must_be_a_boolean() -> None:
    data = to_canonical(ON)
    section = data["vision"]
    assert isinstance(section, dict)
    section["capital_land"] = 1
    with pytest.raises(RulesetError, match=r"vision\.capital_land"):
        parse_ruleset(data)


def test_the_version() -> None:
    """The vision and the fog memory changed: ``SIM_VERSION`` 54 and later."""
    assert SIM_VERSION >= 54
