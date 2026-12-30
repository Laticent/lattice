#!/usr/bin/env python3
"""Feybon's brand mark, "Spectrum Cell": writes every vector file in the kit.

A crystal grid (the structure) whose dots carry the spectrum ribbon (the color) around one gold
core. Structure is ink, color is signal. README.md is the guide; source/draw.py holds the shape
and source/color.py the colors.

    python3 design/logo/generate.py            write svg/, tokens/, the guide's tables and docs/public/
    python3 design/logo/generate.py --check    exit 1 if any committed file differs

Needs only Python. The name's outline, the print values and the smallest sizes come from the JSON
files in source/, each written by the script beside it.
"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "source"))
from color import COLORS, FLOOR, GROUNDS, HEX, contrast, oklch_css  # noqa: E402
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


PRINT = json.load(open(os.path.join(HERE, "source", "print.json")))["cmyk"]
SMALLEST = json.load(open(os.path.join(HERE, "source", "minsize.json")))["smallest"]


def tokens():
    css = ["/* Feybon's brand colors. Written by design/logo/generate.py; do not edit.",
           "   Each fixed color, then two that follow the viewer's system. On a page with its own theme",
           "   switch, set --feybon-bond and --feybon-name from the page's theme instead. */", ":root {"]
    for k, (h, role) in COLORS.items():
        css.append(f"  --feybon-{k}: {h}; /* {oklch_css(h)}; {role}; {contrast(h, HEX['cream']):.2f}:1 on cream, {contrast(h, HEX['night']):.2f}:1 on night */")
    css += ["  --feybon-bond: var(--feybon-navy);", "  --feybon-name: var(--feybon-ink);", "  --feybon-ground: var(--feybon-cream);", "}",
            "@media (prefers-color-scheme: dark) {", "  :root {", "    --feybon-bond: var(--feybon-sky);", "    --feybon-name: var(--feybon-cream);",
            "    --feybon-ground: var(--feybon-night);", "  }", "}", ""]
    data = {k: {"hex": h, "oklch": oklch_css(h), "role": role, "cmyk": PRINT[k],
                "contrast": {"cream": round(contrast(h, HEX["cream"]), 2), "night": round(contrast(h, HEX["night"]), 2)}} for k, (h, role) in COLORS.items()}
    return {"tokens.css": "\n".join(css), "tokens.json": json.dumps(data, indent=2) + "\n"}


def table(head, rows):
    return "\n".join(["| " + " | ".join(head) + " |", "|" + " --- |" * len(head)] + ["| " + " | ".join(r) + " |" for r in rows])


def ratio(a, b):
    v = contrast(a, b)
    return f"**{v:.2f}**" if v >= FLOOR else f"{v:.2f}"


def guide_tables():
    """The guide's measured tables, by marker name."""
    drawn = {False: 2 * FULL["dot"], True: 2 * MIN["dot"]}
    spare = {small: C - reach(small) for small in (False, True)}
    drawn_colors = {d[4] for small in (False, True) for d in dots(small)}
    low = lambda g: min((contrast(h, g), h) for h in drawn_colors)
    def ground(name, g):
        fmt = lambda v: f"**{v:.2f}**" if v >= FLOOR else f"{v:.2f}"
        return [f"{name} `{g}`", ratio(HEX["navy"], g), ratio(HEX["sky"], g), f"{fmt(low(g)[0])} (`{low(g)[1]}`)", ratio(HEX["cream"], g), ratio(HEX["night"], g)]
    space = [
        ("Symbol", "feybon-mark", drawn[False], spare[False], 128),
        ("Small symbol", "feybon-mark-min", drawn[True], spare[True], 128),
        ("Symbol plus name", "feybon-lockup", drawn[False] * SCALE, INSET, 128),
        ("Name", "feybon-wordmark", drawn[False] * SCALE, 0, WORDMARK["bounds"][3] - WORDMARK["bounds"][1]),
    ]
    pct = lambda v: f"{v * 100:.1f}".rstrip("0").rstrip(".") + "%"
    return {
        "colors": table(["Color", "Hex", "OKLCH", "Role", "On cream", "On night"],
                        [[k, f"`{h}`", f"`{oklch_css(h)}`", role, ratio(h, HEX["cream"]), ratio(h, HEX["night"])] for k, (h, role) in COLORS.items()]),
        "print": table(["Color", "C", "M", "Y", "K", "Total ink"], [[k, *map(str, v), f"{sum(v)}%"] for k, v in PRINT.items()]),
        "grounds": table(["Ground", "Navy lines", "Sky lines", "Weakest dot", "Cream tile's edge", "Night tile's edge"], [ground(*g) for g in GROUNDS]),
        "clear-space": table(["Drawing", "Clear space, as a share of the file's height", "Already inside the file", "Add around the file"],
                             [[label, pct(d / h), pct(room / h), "nothing" if room >= d else pct((d - room) / h)] for label, _f, d, room, h in space]),
        "smallest": table(["Drawing", "Smallest width on screen"], [[label, f"{SMALLEST[k]} px"] for label, k in
                          (("Symbol", "mark"), ("Small symbol", "mark-min"), ("Tile", "tile"), ("Small tile", "tile-min"), ("Name", "wordmark"), ("Symbol plus name", "lockup"))]),
    }


def guide():
    """README.md with its measured tables rewritten in place."""
    text = open(os.path.join(HERE, "README.md"), newline="").read()
    for name, body in guide_tables().items():
        text, hits = re.subn(rf"(<!-- table: {name} -->\n).*?(<!-- /table -->)", lambda m: m[1] + body + "\n" + m[2], text, flags=re.S)
        if hits != 1:
            sys.exit(f"README.md needs one <!-- table: {name} --> block")
    return text


# The site's copies. These addresses are linked from outside the repository (the README
# header, decks, bookmarks), so they keep their names.
WEB = {
    "feybon-mark.svg": "feybon-mark.svg",
    "feybon-mark-min.svg": "feybon-mark-min.svg",
    "favicon.svg": "feybon-mark-min.svg",
    "feybon-lockup.svg": "feybon-lockup-on-light.svg",
    "feybon-lockup-dark.svg": "feybon-lockup-on-dark.svg",
}


def main():
    made = files()
    out = {os.path.join(HERE, "svg", k): v for k, v in made.items()}
    out.update({os.path.join(HERE, "tokens", k): v for k, v in tokens().items()})
    out[os.path.join(HERE, "README.md")] = guide()
    out.update({os.path.join(PUBLIC, k): made[v] for k, v in WEB.items()})
    if "--check" in sys.argv[1:]:
        stale = [os.path.relpath(p) for p, v in out.items() if not os.path.exists(p) or open(p, newline="").read() != v]
        if stale:
            sys.exit("out of date, run python3 design/logo/generate.py:\n  " + "\n  ".join(stale))
        print(f"{len(out)} files match")
        return
    for p, v in out.items():
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", newline="") as fh:
            fh.write(v)
    print(f"wrote {len(made)} vector files, the tokens, the guide's tables and {len(WEB)} copies in docs/public/")


if __name__ == "__main__":
    main()
