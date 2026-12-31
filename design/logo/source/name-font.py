#!/usr/bin/env python3
"""Put the outline of the name in a font of its own and write it to source/name-font.json.

The site prints the name as text in this font (generate.py, "On paper"). Text is the one thing every browser
both keeps on paper and darkens when the reader prints without backgrounds. The font holds six letters: the F
carries the whole name, with its spacing, and the other five are empty, so the text is still "Feybon".
Run it again only when wordmark.json changes; generate.py stops if the two disagree.

    pip install fonttools brotli
    python3 design/logo/source/name-font.py
"""
import base64, hashlib, io, json, os, sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from draw import WORDMARK  # noqa: E402

EM = 2048
LICENSE = "Outlines from Fraunces, Copyright 2018 The Fraunces Project Authors. SIL Open Font License 1.1, https://openfontlicense.org"


def build(top, tall):
    """The font, scaled so that one em is the height of the name's box, `top` to `top + tall`.

    The middle of the box, which is the middle of the F, is on the baseline, and the font is as tall above it as
    below. Browsers round those two heights to whole pixels; equal ones round alike, so the name stays centered."""
    (x0, _t, x1, _b), k = WORDMARK["bounds"], EM / tall
    pen = TTGlyphPen(None)
    parse_path(WORDMARK["path"], TransformPen(pen, (k, 0, 0, -k, -x0 * k, (top + tall / 2) * k)))
    empty = TTGlyphPen(None).glyph()
    letters = list(WORDMARK["name"])
    names = [".notdef"] + letters
    half = EM // 2
    font = FontBuilder(EM, isTTF=True)
    font.setupGlyphOrder(names)
    font.setupCharacterMap({ord(c): c for c in letters})
    font.setupGlyf({**{g: empty for g in names}, letters[0]: pen.glyph()})
    font.setupHorizontalMetrics({g: (round((x1 - x0) * k) if g == letters[0] else 0, 0) for g in names})
    font.setupHorizontalHeader(ascent=half, descent=-half)
    font.setupNameTable({"familyName": "Feybon Name", "styleName": "Regular", "licenseDescription": LICENSE})
    font.setupOS2(fsType=0, sTypoAscender=half, sTypoDescender=-half, sTypoLineGap=0, usWinAscent=half, usWinDescent=half, fsSelection=0x40)
    font.setupPost(keepGlyphNames=False)
    font.font["head"].created = font.font["head"].modified = 2082844800  # 1970: the same bytes on every run
    font.font.recalcTimestamp = False
    font.font.flavor = "woff2"
    out = io.BytesIO()
    font.save(out)
    return out.getvalue()


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(HERE))
    from generate import name_box
    _x0, top, _wide, tall = name_box()
    data = build(top, tall)
    with open(os.path.join(HERE, "name-font.json"), "w") as f:
        json.dump({"outline": hashlib.sha256(WORDMARK["path"].encode()).hexdigest(), "box": [round(top, 3), round(tall, 3)], "woff2": base64.b64encode(data).decode()}, f, indent=1)
        f.write("\n")
    print(f"wrote source/name-font.json, a font of {len(data)} bytes")
