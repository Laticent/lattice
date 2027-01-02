#!/usr/bin/env python3
"""The kit's colors and the arithmetic on them. Import it, or run it to print the measurements.

Contrast is the WCAG 2 ratio. OKLCH follows Ottosson's OKLab matrices.
"""
import math

# hex, role. These are the symbol's colors as drawn; nothing here is new.
COLORS = {
    "navy":      ("#003D66", "lines on a light ground"),
    "sky":       ("#4FA8DA", "lines on a dark ground"),
    "gold":      ("#C8A040", "the core"),
    "gold-deep": ("#7A5A10", "the core's inner ring"),
    "ink":       ("#1E1A15", "the name on a light ground"),
    "cream":     ("#FAF7F2", "the light ground, and the name on a dark ground"),
    "night":     ("#15110D", "the dark ground"),
    "blue":      ("#5B86B8", "dot 1 of the spectrum"),
    "violet":    ("#7B72C0", "dot 2 of the spectrum"),
    "plum":      ("#A8628A", "dot 3 of the spectrum"),
    "red":       ("#C45D5D", "dot 4 of the spectrum"),
    "amber":     ("#D08C42", "dot 5 of the spectrum"),
    "olive":     ("#B8A032", "dot 6 of the spectrum"),
}
HEX = {name: value for name, (value, _role) in COLORS.items()}
SPECTRUM = ["blue", "violet", "plum", "red", "amber", "olive"]
FLOOR = 3.0  # WCAG 1.4.11, graphical objects

GROUNDS = [
    ("white", "#FFFFFF"), ("cream", HEX["cream"]), ("light gray", "#E5E5E5"), ("gray 25%", "#BFBFBF"),
    ("mid gray", "#808080"), ("gray 65%", "#595959"), ("brand navy", HEX["navy"]),
    ("GitHub dark", "#0D1117"), ("night", HEX["night"]), ("black", "#000000"),
]


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def linear(h):
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (v / 255 for v in rgb(h))]


def luminance(h):
    r, g, b = linear(h)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def oklch(h):
    r, g, b = linear(h)
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    return L, math.hypot(A, B), math.degrees(math.atan2(B, A)) % 360


def oklch_css(h):
    L, C, H = oklch(h)
    return f"oklch({L * 100:.1f}% {C:.3f} {H:.1f})"


if __name__ == "__main__":
    print(f"{'color':<10}{'hex':<9}{'OKLCH':<28}{'on cream':>9}{'on night':>10}")
    for n, h in HEX.items():
        print(f"{n:<10}{h:<9}{oklch_css(h):<28}{contrast(h, HEX['cream']):>9.2f}{contrast(h, HEX['night']):>10.2f}")
    dots = SPECTRUM + ["gold"]
    print(f"\n{'ground':<13}{'navy line':>10}{'sky line':>10}{'dots, low':>11}{'dots, high':>11}{'cream edge':>12}{'night edge':>12}")
    for n, g in GROUNDS:
        d = [contrast(HEX[x], g) for x in dots]
        print(f"{n:<13}{contrast(HEX['navy'], g):>10.2f}{contrast(HEX['sky'], g):>10.2f}{min(d):>11.2f}{max(d):>11.2f}"
              f"{contrast(HEX['cream'], g):>12.2f}{contrast(HEX['night'], g):>12.2f}")
