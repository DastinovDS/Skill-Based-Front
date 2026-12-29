"""Checks the map crops of `crops.ts`: no place of a chapter's map is cut by the edge of its card.

mise exec -- uv run python docs/design/mockups/src/chapter-screens/crops.py
"""

import json
import re
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parents[4]
MAPS = {
    "units": "tut-move",
    "economy": "tut-supply",
    "building": "tut-build",
    "attack": "tut-attack",
    "defence": "tut-defence",
    "group-orders": "tut-group",
    "supply-distribution": "tut-flow",
}
# The cards: the large form, a phone, a tablet, a phone held sideways.
CARDS = [(424, 288), (340, 198), (340, 189), (310, 172), (560, 326), (280, 181), (228, 147)]


def fit(
    box: list[int], aspect: float, width: int, height: int
) -> tuple[float, float, float, float]:
    """The same as `fitBox` of `crops.ts`."""
    x0, y0, x1, y1 = box
    w = max(x1 - x0, (y1 - y0) * aspect)
    h = w / aspect
    if w > width:
        w, h = width, width / aspect
    if h > height:
        w, h = height * aspect, height
    x = min(max(0, (x0 + x1 - w) / 2), width - w)
    y = min(max(0, (y0 + y1 - h) / 2), height - h)
    return x, y, w, h


def main() -> None:
    source = (HERE / "crops.ts").read_text()
    for chapter, name in MAPS.items():
        found = re.search(rf"'?{chapter}'?: {{ box: (\[[^]]*]), goals: (\[[^]]*])", source)
        assert found is not None
        box, goals = json.loads(found[1]), json.loads(found[2].replace("'", '"'))
        world = json.loads((ROOT / "maps/tutorial" / f"{name}.json").read_text())
        cut: list[str] = []
        for card in CARDS:
            x, y, w, h = fit(box, card[0] / card[1], 1200, 700)
            k = w / card[0]
            for node in world["nodes"]:
                r = 5 if node["kind"] == "province" else 8.5
                r = 11 if node["capital_of"] is not None else r
                r = (r + (9 if node["name"] in goals else 4)) * k
                gaps = (node["x"] - x, x + w - node["x"], node["y"] - y, y + h - node["y"])
                if min(gaps) < r and (min(gaps) > -r or node["name"] in goals):
                    cut.append(f"{node['name']} at {card[0]}x{card[1]}")
        print(f"{chapter}: {', '.join(cut) or 'whole'}")


if __name__ == "__main__":
    main()
