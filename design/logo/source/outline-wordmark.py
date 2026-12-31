#!/usr/bin/env python3
"""Outline the name "Feybon" from Fraunces and write it to source/wordmark.json.

A logo that holds live text changes with the viewer's fonts, so the kit ships the name as a
path. This is the only step that needs the font; generate.py reads the JSON and needs nothing
but Python. Run it again only to change the name, the face or the spacing.

The font is Fraunces 600 from npm, checked by SHA-256 (SIL Open Font License 1.1, which allows
outlines in artwork). assets/fonts/ ships 400 and 700 only, and the name is set in 600.

    pip install fonttools brotli uharfbuzz
    npm pack @fontsource/fraunces@5.3.0 && tar xzf fontsource-fraunces-5.3.0.tgz
    python3 design/logo/source/outline-wordmark.py package/files/fraunces-latin-600-normal.woff2
"""
import hashlib, json, os, sys, tempfile
import uharfbuzz as hb
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

SHA256 = "3a1de7711d147bad4422825045f87597fd77cca72e7c96d3b0a81735d00dda82"
NAME, SIZE, SPACING = "Feybon", 70, -1.0
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "wordmark.json")


def shape(path):
    """[(glyph name, advance, x offset)] in font units, as a browser sets the name.

    A shaper, not the character map: Fraunces maps "n" to a leaning letter and swaps it for the
    upright one through a substitution rule, and the pair spacing is a rule too.
    """
    hbfont = hb.Font(hb.Face(hb.Blob.from_file_path(path)))
    buf = hb.Buffer()
    buf.add_str(NAME)
    buf.guess_segment_properties()
    hb.shape(hbfont, buf)
    return [(hbfont.glyph_to_string(i.codepoint), p.x_advance, p.x_offset) for i, p in zip(buf.glyph_infos, buf.glyph_positions)]


def main(path):
    data = open(path, "rb").read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        sys.exit(f"{path} is not the pinned Fraunces 600 file")
    font = TTFont(path)
    # HarfBuzz does not read woff2, so hand it the same font uncompressed.
    font.flavor = None
    ttf = os.path.join(tempfile.mkdtemp(), "fraunces-600.ttf")
    font.save(ttf)
    glyphs, k = font.getGlyphSet(), SIZE / font["head"].unitsPerEm
    pen, x = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip(".")), 0.0
    box = [1e9, 1e9, -1e9, -1e9]
    cap = None
    for g, advance, dx in shape(ttf):
        t = (k, 0, 0, -k, x + dx * k, 0)
        glyphs[g].draw(TransformPen(pen, t))
        b = BoundsPen(glyphs)
        glyphs[g].draw(TransformPen(b, t))
        box = [min(box[0], b.bounds[0]), min(box[1], b.bounds[1]), max(box[2], b.bounds[2]), max(box[3], b.bounds[3])]
        cap = cap or -b.bounds[1]  # the F: its top is the cap height
        x += advance * k + SPACING
    hhea = font["hhea"]
    json.dump({
        "name": NAME, "font": "Fraunces 600", "version": font["name"].getDebugName(5), "sha256": SHA256,
        "size": SIZE, "letterSpacing": SPACING,
        # Where the baseline falls below an SVG text's `dominant-baseline: central`, so the outlined
        # lockup puts the name where the live text was.
        "centralToBaseline": round((hhea.ascent + hhea.descent) / 2 * k, 3),
        "capHeight": round(cap, 3), "bounds": [round(v, 3) for v in box], "path": pen.getCommands(),
    }, open(OUT, "w"), indent=1)
    open(OUT, "a").write("\n")
    print(f"wrote {OUT}: box {[round(v, 2) for v in box]}, cap height {cap:.2f}")


if __name__ == "__main__":
    main(sys.argv[1])
