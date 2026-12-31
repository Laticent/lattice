#!/usr/bin/env python3
"""Convert the kit's colors to CMYK and write source/print.json. generate.py puts them in the tokens and the guide.

The profile is Ghostscript's default_cmyk.icc (generic coated paper), checked by SHA-256. Relative
colorimetric with black point compensation. A press's own profile gives other numbers.

    pip install pillow
    apt-get download libgs-common && dpkg-deb -x libgs-common_*.deb x
    python3 design/logo/source/print.py x/usr/share/color/icc/ghostscript/default_cmyk.icc
"""
import hashlib, json, os, sys
from PIL import Image, ImageCms
from color import HEX, rgb

SHA256 = "8472fa1493a024b800b67dee9424835ec0c41ab79490200ae8ec4a689fd1b9a9"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "print.json")


def main(path):
    if hashlib.sha256(open(path, "rb").read()).hexdigest() != SHA256:
        sys.exit(f"{path} is not the pinned profile")
    to_cmyk = ImageCms.buildTransform(ImageCms.createProfile("sRGB"), path, "RGB", "CMYK",
                                      renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC, flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
    out = {}
    for name, h in HEX.items():
        px = ImageCms.applyTransform(Image.new("RGB", (1, 1), rgb(h)), to_cmyk).getpixel((0, 0))
        out[name] = [round(v / 255 * 100) for v in px]
    json.dump({"profile": "Ghostscript default_cmyk.icc", "sha256": SHA256, "cmyk": out}, open(OUT, "w"), indent=1)
    open(OUT, "a").write("\n")
    for name, v in out.items():
        print(f"{name:<10}{v}  total {sum(v)}%")


if __name__ == "__main__":
    main(sys.argv[1])
