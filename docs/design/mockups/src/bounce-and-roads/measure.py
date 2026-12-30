"""Contrast of the own roads of ``bounce-and-roads.html`` (#1160).

The layers of ``roads.ts`` (repeated here) are laid over the baked ground beside every road of the
pool maps, by the terrain of the nearest place. Run it with ``mise exec -- uv run python``.

``ground``: the brightest part of the road against the ground, ``dark`` its darkest; ``charge``:
the fill of a charge on the way against what it lies on; ``light``: how much light the road adds to
the map, the difference in L* summed over its width (only what is brighter than the ground).
"""

import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[5]
COLOURS = {
    line.split(":")[0].strip(): int(line.split(":")[1].strip(" ,\n"), 16)
    for line in (ROOT / "apps/client/src/theme/tokens.ts")
    .read_text()
    .split("PLAYER_COLOURS: Readonly<Record<PlayerColour, number>> = {")[1]
    .split("}")[0]
    .strip()
    .splitlines()
    if ": 0x" in line
}
BG, LANE, GREY = 0x0D1117, 0xE6EDF3, 0xAAB2BD
# (from the middle, width, colour or None for the player's, alpha), bottom to top.
LOOKS: dict[str, list[tuple[float, float, int | None, float]]] = {
    "today": [(0, 5.6, None, 0.62 * 0.74), (0, 2, LANE, 0.95 * 0.74)],
    "A": [(0, 6.8, BG, 0.55), (-2.4, 1.2, None, 0.8), (2.4, 1.2, None, 0.8)],
    "B": [(0, 6.4, BG, 0.75), (0, 3.4, None, 0.62)],
    "C": [(0, 5.6, BG, 0.45), (0, 2, GREY, 0.75)],
}


def rgb(c: int) -> np.ndarray:
    return np.array([c >> 16, (c >> 8) & 255, c & 255], dtype=float)


def lum(c: np.ndarray) -> np.ndarray:
    s = c / 255
    lin = np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
    return lin @ np.array([0.2126, 0.7152, 0.0722])


def lstar(c: np.ndarray) -> np.ndarray:
    y = lum(c)
    return np.where(y > 0.008856, 116 * np.cbrt(y) - 16, 903.3 * y)


def ratio(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    la, lb = lum(a), lum(b)
    return (np.maximum(la, lb) + 0.05) / (np.minimum(la, lb) + 0.05)


def grounds() -> dict[str, np.ndarray]:
    out: dict[str, list[np.ndarray]] = {}
    for name in ("ridge", "highway", "narrows", "crossroads"):
        m = json.loads((ROOT / f"maps/{name}.json").read_text())
        img = np.asarray(Image.open(ROOT / f"maps/{name}.bg.webp").convert("RGB"), dtype=float)
        k = img.shape[1] / m["meta"]["width"]
        spots = np.array([[n["x"], n["y"]] for n in m["nodes"]], dtype=float)
        for e in m["edges"]:
            a, b = spots[e["a"]], spots[e["b"]]
            d = (b - a) / np.hypot(*(b - a))
            for f in np.linspace(0.2, 0.8, 13):
                for side in (-9, 9):
                    p = a + (b - a) * f + np.array([-d[1], d[0]]) * side
                    x, y = (p * k).astype(int)
                    patch = img[max(0, y - 2) : y + 3, max(0, x - 2) : x + 3].mean(axis=(0, 1))
                    terrain = m["nodes"][int(np.argmin(np.hypot(*(spots - p).T)))]["terrain"]
                    if patch[2] > patch[0] + 12 and patch[2] >= patch[1]:
                        terrain = "water"
                    out.setdefault(terrain, []).append(patch)
    return {k: np.array(v) for k, v in out.items()}


def section(look: str, ground: np.ndarray, own: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The colours across the road, 0.2 units apart, for every ground: (grounds, across, rgb)."""
    ys = np.arange(-5, 5.01, 0.2)
    px = np.repeat(ground[:, None, :], len(ys), axis=1)
    for mid, width, colour, alpha in LOOKS[look]:
        on = np.abs(ys - mid) <= width / 2
        c = own if colour is None else rgb(colour)
        px[:, on] = px[:, on] * (1 - alpha) + c * alpha
    return ys, px


def main() -> None:
    lands = grounds()
    print("terrain samples", {k: (len(v), round(float(lstar(v).mean()))) for k, v in lands.items()})
    for look in LOOKS:
        print(f"\n{look}")
        for terrain, ground in lands.items():
            low, dark, charge, light = [], [], [], []
            for own in map(rgb, COLOURS.values()):
                ys, px = section(look, ground, own)
                best = np.argmax(lum(px), axis=1)
                top = px[np.arange(len(px)), best]
                low.append(float(np.median(ratio(top, ground))))
                deep = px[np.arange(len(px)), np.argmin(lum(px), axis=1)]
                dark.append(float(np.median(ratio(deep, ground))))
                under = px[:, np.abs(ys) <= 2.6].mean(axis=1)
                charge.append(float(np.median(ratio(under, own[None]))))
                diff = np.maximum(0, lstar(px) - lstar(ground)[:, None])
                light.append(float(np.median(diff.sum(axis=1) * 0.2)))
            print(
                f"  {terrain:10} ground {min(low):4.1f}..{max(low):4.1f}"
                f"  dark {min(dark):4.1f}..{max(dark):4.1f}"
                f"  charge {min(charge):4.1f}..{max(charge):4.1f}"
                f"  light {min(light):4.0f}..{max(light):4.0f}"
            )


if __name__ == "__main__":
    main()
