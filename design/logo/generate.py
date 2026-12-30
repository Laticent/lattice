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
import hashlib, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "source"))
from color import COLORS, FLOOR, GROUNDS, HEX, contrast, oklch_css  # noqa: E402
from draw import C, FULL, MIN, WORDMARK, bonds, dots, n, reach, symbol  # noqa: E402
from shorten import compact  # noqa: E402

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


# The lockup, the owner's pick of 2026-12-30. In both sizes the symbol's middle sits on the middle of the
# capital F, so it stands as far above the F as below the baseline; two outer dots of space part the symbol
# and the name, and one outer dot stays clear all around. The small symbol has fewer dots and thinner lines
# on a small screen, so it stands a little taller beside the name.
CAP = 49                              # the capital F's height, where the name is set at 70
SYMBOL_HEIGHT = {False: 62, True: 70}  # the symbol's height beside it


def lockup_layout(small=False):
    """Where the parts go: scale, dot, center (of the symbol, both ways), name_x, baseline, w, h."""
    x0, _top, x1, foot = WORDMARK["bounds"]
    half = SYMBOL_HEIGHT[small] / 2
    scale = half / reach(small)
    dot = 2 * (MIN if small else FULL)["dot"] * scale
    center = dot + half
    name_x, baseline = center + half + 2 * dot - x0, center + CAP / 2
    return dict(scale=scale, dot=dot, center=center, name_x=name_x, baseline=baseline, w=name_x + x1 + dot, h=baseline + foot + dot)


def lockup(bond, name, ink=None, small=False):
    at = lockup_layout(small)
    shift = at["center"] - C * at["scale"]
    return svg(at["w"], at["h"], f'<g transform="translate({shift:.3f} {shift:.3f}) scale({at["scale"]:.4f})">{symbol(bond, small, ink)}</g>'
               f'<path transform="translate({n(at["name_x"])} {n(at["baseline"])})" fill="{ink or name}" d="{WORDMARK["path"]}"/>')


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
        f[f"feybon-lockup-min-on-{on}.svg"] = lockup(**c, small=True)
    for ground in ("cream", "night"):
        f[f"feybon-tile-{ground}.svg"] = tile(ground)
        f[f"feybon-tile-min-{ground}.svg"] = tile(ground, small=True)
    for name, ink in (("black", "#000000"), ("white", "#FFFFFF"), ("currentcolor", "currentColor")):
        f[f"single-color/feybon-mark-{name}.svg"] = mark(None, ink=ink)
        f[f"single-color/feybon-mark-min-{name}.svg"] = mark(None, small=True, ink=ink)
        f[f"single-color/feybon-wordmark-{name}.svg"] = wordmark(ink)
        f[f"single-color/feybon-lockup-{name}.svg"] = lockup(None, None, ink=ink)
        f[f"single-color/feybon-lockup-min-{name}.svg"] = lockup(None, None, ink=ink, small=True)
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
    beside = {small: lockup_layout(small) for small in (False, True)}
    space = [
        ("Symbol", "feybon-mark", drawn[False], spare[False], 128),
        ("Small symbol", "feybon-mark-min", drawn[True], spare[True], 128),
        *((label, f, beside[small]["dot"], beside[small]["dot"], beside[small]["h"]) for label, f, small in
          (("Symbol plus name", "feybon-lockup", False), ("Small symbol plus name", "feybon-lockup-min", True))),
        ("Name", "feybon-wordmark", beside[False]["dot"], 0, WORDMARK["bounds"][3] - WORDMARK["bounds"][1]),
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
                          (("Symbol", "mark"), ("Small symbol", "mark-min"), ("Tile", "tile"), ("Small tile", "tile-min"), ("Name", "wordmark"), ("Symbol plus name", "lockup"), ("Small symbol plus name", "lockup-min"))]),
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
    "feybon-lockup-min.svg": "feybon-lockup-min-on-light.svg",
    "feybon-lockup-min-dark.svg": "feybon-lockup-min-on-dark.svg",
}


DOCS = os.path.join(HERE, "..", "..", "docs", "src")


def name_box():
    """The name's box on the site: left, top, width, height, with the middle of the capital F on its middle."""
    x0, _top, x1, foot = WORDMARK["bounds"]
    tall = CAP + 2 * (foot + 0.6)             # as far above the F's middle as below it, and a sliver under the y
    return x0, -CAP / 2 - tall / 2, x1 - x0, tall


def name_font():
    """The font the site prints the name in, from source/name-font.json."""
    with open(os.path.join(HERE, "source", "name-font.json")) as f:
        font = json.load(f)
    _x0, top, _wide, tall = name_box()
    if font["outline"] != hashlib.sha256(WORDMARK["path"].encode()).hexdigest() or font["box"] != [round(top, 3), round(tall, 3)]:
        sys.exit("source/name-font.json does not match the name's outline. Run: python3 design/logo/source/name-font.py")
    return font["woff2"]


def site():
    """The site's own small lockup (docs/src/components/site/BrandLockup.tsx): its measures, and the name as a
    mask in the shared stylesheet, so no page's HTML carries the outline."""
    at, (x0, top, wide, tall) = lockup_layout(small=True), name_box()
    box = 128 * at["scale"]                   # the symbol's file, with its margin
    outline = f"%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='{n(x0)} {n(top)} {n(wide)} {n(tall)}'%3E%3Cpath d='{compact(WORDMARK['path'])}'/%3E%3C/svg%3E"
    return {
        os.path.join(DOCS, "components", "site", "brand-lockup.generated.ts"): f"""// Written by design/logo/generate.py; do not edit.
/** The small logo's measures, in units where the capital F is CAP tall. */
export const CAP = {CAP};
/** The symbol's box, which holds a margin around the symbol. */
export const SYMBOL = {n(box)};
/** From the symbol's box to the name. */
export const GAP = {n(at["name_x"] + x0 - at["center"] - box / 2)};
export const NAME_WIDTH = {n(wide)};
/** The name's box, with the middle of the capital F on its middle. */
export const NAME_HEIGHT = {n(tall)};
""",
        os.path.join(DOCS, "styles", "brand-name.generated.css"): f"""/* Written by design/logo/generate.py; do not edit. */
/* The name in the logo's own letters, in the color of the text around it (components/site/BrandLockup.tsx).
   preserve-parent-color: Windows contrast themes repaint a background, which would hide the name.
   No display: every place is a flex row, and the Studio hides the name at small widths. */
.brand-name {{
	--brand-name: url("data:image/svg+xml,{outline}");
	flex: none;
	background: currentColor;
	forced-color-adjust: preserve-parent-color;
	-webkit-mask: var(--brand-name) 0 0 / 100% 100% no-repeat;
	mask: var(--brand-name) 0 0 / 100% 100% no-repeat;
}}
/* On paper the name is text, in a font that holds only this outline (design/logo/source/name-font.py; outlines
   from Fraunces, SIL Open Font License 1.1). Browsers leave backgrounds off paper, some PDF viewers draw a mask as
   a solid bar, and only text is darkened when a dark page prints on white. */
@font-face {{
	font-family: "Feybon Name";
	src: url("data:font/woff2;base64,{name_font()}") format("woff2");
}}
@media print {{
	.brand-name {{
		container-type: size;
		break-inside: avoid;
		background: none;
		-webkit-mask: none;
		mask: none;
	}}
	.brand-name::before {{
		content: "{WORDMARK['name']}";
		display: block;
		font: 400 min(100cqh, {n(100 * tall / wide)}cqw)/100cqh "Feybon Name", var(--font-display, Georgia, serif);
		letter-spacing: 0;
		white-space: nowrap;
	}}
}}
""",
    }


def main():
    made = files()
    out = {os.path.join(HERE, "svg", k): v for k, v in made.items()}
    out.update({os.path.join(HERE, "tokens", k): v for k, v in tokens().items()})
    out[os.path.join(HERE, "README.md")] = guide()
    out.update({os.path.join(PUBLIC, k): made[v] for k, v in WEB.items()})
    out.update(site())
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
    print(f"wrote {len(made)} vector files, the tokens, the guide's tables and {len(WEB)} copies in docs/public/, and the site's own drawing")


if __name__ == "__main__":
    main()
