"""The symbol's geometry, shared by generate.py and the measuring scripts.

Every number about shape lives here: the grid step, the bond width, the dot sizes and the gap
around a dot. The adaptive files paint that gap as a ground-colored ring (their bytes are also
the engine's built-in logo, so they never change here). Every other file leaves it open: the
bond simply stops short of the dot, so the gap is always the color of whatever is behind it.
On cream and on night the two look the same.
"""
import json, math, os
from color import HEX, SPECTRUM, rgb

HERE = os.path.dirname(os.path.abspath(__file__))
WORDMARK = json.load(open(os.path.join(HERE, "wordmark.json")))
C = 64  # the center of the 128 box
FULL = dict(step=25, bond=5.2, dot=8.0, core=11.0, halo=1.7, core_halo=2.2, ring=3.6)
MIN = dict(step=33, bond=6.4, dot=11, core=14, halo=1.7, core_halo=2.2, ring=3.6)
_K = math.cos(math.radians(45))


def ribbon(t):
    """The spectrum ribbon at t in [0, 1], left to right."""
    n = len(SPECTRUM) - 1
    f = max(0.0, min(1.0, t)) * n
    i = min(int(f), n - 1)
    a, b = rgb(HEX[SPECTRUM[i]]), rgb(HEX[SPECTRUM[i + 1]])
    return "#%02X%02X%02X" % tuple(round(a[k] + (b[k] - a[k]) * (f - i)) for k in range(3))


def place(i, j, step):
    """A grid cell's center on the canvas: the grid turned 45 degrees."""
    return C + (i - j) * step * _K, C + (i + j) * step * _K


def dots(small=False):
    """[(x, y, radius, gap radius, color, is core)], in the order they are drawn."""
    g = MIN if small else FULL
    if small:
        cells = [(-1, -1), (1, -1), (1, 1), (-1, 1), (0, 0)]
        named = {(-1, -1): "blue", (1, -1): "plum", (1, 1): "amber", (-1, 1): "violet"}
    else:
        cells = [(i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    out = []
    for i, j in cells:
        x, y = place(i, j, g["step"])
        if (i, j) == (0, 0):
            out.append((x, y, g["core"], g["core"] + g["core_halo"], HEX["gold"], True))
        else:
            color = HEX[named[(i, j)]] if small else ribbon((x - C) / (2 * 2 * g["step"] * _K) + 0.5)
            out.append((x, y, g["dot"], g["dot"] + g["halo"], color, False))
    return out


def bonds(small=False):
    """Pairs of grid cells joined by a bond."""
    if small:
        return [((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))]
    r = (-1, 0, 1)
    return [(a, b) for i in r for j in r for a, b in [((i, j), (i + 1, j)), ((i, j), (i, j + 1))] if max(b) < 2]


def n(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def bond_path(small=False):
    """All bonds as one path, each end cut on the arc of the gap around its dot."""
    g = MIN if small else FULL
    gap = {(0, 0): g["core"] + g["core_halo"]}
    h, out = g["bond"] / 2, []
    for a, b in bonds(small):
        (ax, ay), (bx, by) = place(*a, g["step"]), place(*b, g["step"])
        d = math.hypot(bx - ax, by - ay)
        ux, uy = (bx - ax) / d, (by - ay) / d
        ra, rb = (gap.get(c, g["dot"] + g["halo"]) for c in (a, b))
        s, e = math.sqrt(ra * ra - h * h), d - math.sqrt(rb * rb - h * h)
        p = lambda along, side: f"{n(ax + ux * along - uy * side)} {n(ay + uy * along + ux * side)}"
        out.append(f"M{p(s, -h)}L{p(e, -h)}A{n(rb)} {n(rb)} 0 0 0 {p(e, h)}L{p(s, h)}A{n(ra)} {n(ra)} 0 0 0 {p(s, -h)}Z")
    return "".join(out)


def symbol(bond, small=False, ink=None):
    """The symbol's markup. `ink` draws the whole of it in one color, without the core's ring."""
    g = MIN if small else FULL
    p = [f'<path fill="{ink or bond}" d="{bond_path(small)}"/>']
    for x, y, r, _gap, color, core in dots(small):
        p.append(f'<circle cx="{n(x)}" cy="{n(y)}" r="{n(r)}" fill="{ink or color}"/>')
        if core and not ink:
            p.append(f'<circle cx="{n(x)}" cy="{n(y)}" r="{n(r - g["ring"])}" stroke="{HEX["gold-deep"]}" stroke-width="1.5" opacity=".55"/>')
    return "".join(p)


def reach(small=False):
    """How far the symbol's paint reaches from its center: the outer dot's far edge."""
    return max(math.hypot(x - C, y - C) + r for x, y, r, *_ in dots(small))
