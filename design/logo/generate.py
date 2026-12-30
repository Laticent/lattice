#!/usr/bin/env python3
"""Feybon's brand mark, "Spectrum Cell": writes every vector file in the kit.

A crystal grid (the structure) whose dots carry the spectrum ribbon (the color) around one gold
core. Structure is ink, color is signal. README.md is the guide; source/draw.py holds the shape
and source/color.py the colors.

    python3 design/logo/generate.py            write svg/ and the copies in docs/public/
    python3 design/logo/generate.py --check    exit 1 if any committed file differs

Needs only Python. The name's outline comes from source/wordmark.json.
"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "source"))
from color import HEX  # noqa: E402
from draw import C, FULL, MIN, WORDMARK, bonds, dots, n, reach, symbol  # noqa: E402

PUBLIC = os.path.join(HERE, "..", "..", "docs", "public")
ON = {"light": dict(bond=HEX["navy"], name=HEX["ink"]), "dark": dict(bond=HEX["sky"], name=HEX["cream"])}


def svg(w, h, body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n(w)} {n(h)}" fill="none">{body}</svg>\n'


def adaptive(small):
    """The adaptive symbol. Its small form is byte for byte the engine's built-in logo
    (lib/base/_logo, lib/core/logo-builtins.js), which rendered decks carry: do not reformat it."""
    g = MIN if small else FULL
    navy, sky, cream, night = (HEX[k] for k in ("navy", "sky", "cream", "night"))
    p = [f"<style>.bond{{stroke:{navy}}}.halo{{fill:{cream}}}@media(prefers-color-scheme:dark)"
         f"{{.bond{{stroke:{sky}}}.halo{{fill:{night}}}}}</style>",
         f'<g transform="rotate(45 {C} {C})" stroke-linecap="round">']
    for a, b in bonds(small):
        x1, y1, x2, y2 = (C + v * g["step"] for v in (*a, *b))
        p.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{navy}" class="bond" stroke-width="{g["bond"]}"/>')
    p.append("</g>")
    for x, y, r, gap, color, core in dots(small):
        p.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{gap:.1f}" fill="{cream}" class="halo"/>')
        p.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{color}"/>')
        if core:
            p.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r - g["ring"]:.1f}" fill="none" stroke="{HEX["gold-deep"]}" stroke-width="1.5" opacity="0.55"/>')
    return svg(128, 128, "".join(p))


def mark(bond, small=False, ink=None):
    return svg(128, 128, symbol(bond, small, ink))


def wordmark(fill):
    x0, y0, x1, y1 = WORDMARK["bounds"]
    return svg(x1 - x0, y1 - y0, f'<path transform="translate({n(-x0)} {n(-y0)})" fill="{fill}" d="{WORDMARK["path"]}"/>')


# The lockup: the symbol at 15/16, the name at x 156 and centered on y 66 as the live text was. The box
# ends as far past the name as it starts before the symbol.
SCALE, NAME_X, NAME_Y = 0.9375, 156, 66 + WORDMARK["centralToBaseline"]
INSET = 4 + SCALE * (C - reach())
LOCKUP_W = round(NAME_X + WORDMARK["bounds"][2] + INSET)


def lockup(bond, name, ink=None):
    return svg(LOCKUP_W, 128, f'<g transform="translate(4 4) scale({SCALE})">{symbol(bond, ink=ink)}</g>'
               f'<path transform="translate({NAME_X} {n(NAME_Y)})" fill="{ink or name}" d="{WORDMARK["path"]}"/>')


# The tile: the symbol on its own ground, for grounds that swallow it. It never adapts.
TILE_RADIUS = 28
TILE_SCALE = {False: 1.06, True: 0.8}


def tile(ground, small=False):
    s, on = TILE_SCALE[small], {"cream": "light", "night": "dark"}[ground]
    return svg(128, 128, f'<rect width="128" height="128" rx="{TILE_RADIUS}" fill="{HEX[ground]}"/>'
               f'<g transform="translate({n(C - C * s)} {n(C - C * s)}) scale({s})">{symbol(ON[on]["bond"], small)}</g>')


def files():
    """{path under svg/: contents}"""
    f = {"feybon-mark.svg": adaptive(False), "feybon-mark-min.svg": adaptive(True)}
    for on, c in ON.items():
        f[f"feybon-mark-on-{on}.svg"] = mark(c["bond"])
        f[f"feybon-mark-min-on-{on}.svg"] = mark(c["bond"], small=True)
        f[f"feybon-wordmark-on-{on}.svg"] = wordmark(c["name"])
        f[f"feybon-lockup-on-{on}.svg"] = lockup(**c)
    for ground in ("cream", "night"):
        f[f"feybon-tile-{ground}.svg"] = tile(ground)
        f[f"feybon-tile-min-{ground}.svg"] = tile(ground, small=True)
    for name, ink in (("black", "#000000"), ("white", "#FFFFFF"), ("currentcolor", "currentColor")):
        f[f"single-color/feybon-mark-{name}.svg"] = mark(None, ink=ink)
        f[f"single-color/feybon-mark-min-{name}.svg"] = mark(None, small=True, ink=ink)
        f[f"single-color/feybon-wordmark-{name}.svg"] = wordmark(ink)
        f[f"single-color/feybon-lockup-{name}.svg"] = lockup(None, None, ink=ink)
    return f


# The site's copies. The first five addresses are linked from outside the repository (the README
# header, decks, bookmarks), so they keep their names.
WEB = {
    "feybon-mark.svg": "feybon-mark.svg",
    "feybon-mark-min.svg": "feybon-mark-min.svg",
    "favicon.svg": "feybon-mark-min.svg",
    "feybon-lockup.svg": "feybon-lockup-on-light.svg",
    "feybon-lockup-dark.svg": "feybon-lockup-on-dark.svg",
    "feybon-mark-min-on-light.svg": "feybon-mark-min-on-light.svg",
    "feybon-mark-min-on-dark.svg": "feybon-mark-min-on-dark.svg",
}


def main():
    made = files()
    out = {os.path.join(HERE, "svg", k): v for k, v in made.items()}
    out.update({os.path.join(PUBLIC, k): made[v] for k, v in WEB.items()})
    if "--check" in sys.argv[1:]:
        stale = [os.path.relpath(p) for p, v in out.items() if not os.path.exists(p) or open(p, newline="").read() != v]
        if stale:
            sys.exit("out of date, run python3 design/logo/generate.py:\n  " + "\n  ".join(stale))
        print(f"{len(out)} vector files match")
        return
    for p, v in out.items():
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", newline="") as fh:
            fh.write(v)
    print(f"wrote {len(made)} files to svg/ and {len(WEB)} copies to docs/public/")


if __name__ == "__main__":
    main()
