#!/usr/bin/env python3
"""Compare the text boxes of two editable PowerPoints: python3 -I compare-pptx.py reference.pptx made.pptx. A slide fails when its text differs, a box moves or changes by more than 1% of the slide's width, or a font size changes by more than 3%."""
import re, sys, zipfile
def slides(f):
    z = zipfile.ZipFile(f); names = sorted((n for n in z.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', n)), key=lambda n: int(re.search(r'\d+', n)[0])); width = int(re.search(rb'<p:sldSz[^>]*\bcx="(\d+)"', z.read('ppt/presentation.xml'))[1]); out = []
    for n in names:
        boxes = []
        for sp in re.findall(r'<p:sp>.*?</p:sp>', z.read(n).decode(), re.S):
            text = ' '.join(re.findall(r'<a:t>([^<]*)</a:t>', sp)); g = re.search(r'<a:off x="(-?\d+)" y="(-?\d+)"/>\s*<a:ext cx="(\d+)" cy="(\d+)"', sp)
            if text.strip() and g: boxes.append((re.sub(r'\s+', '', text), [int(v) / width * 100 for v in g.groups()], sorted(map(int, re.findall(r'\bsz="(\d+)"', sp)))))
        out.append(sorted(boxes))
    return out
a, b = slides(sys.argv[1]), slides(sys.argv[2]); bad = 0
if len(a) != len(b): sys.exit(f'FAIL {len(a)} slides against {len(b)}')
for n, (x, y) in enumerate(zip(a, b), 1):
    if [w[0] for w in x] != [w[0] for w in y]: print(f'slide {n}: the text differs, {len(x)} boxes against {len(y)}'); bad += 1; continue
    off = [w[0][:40] for w, v in zip(x, y) if any(abs(p - q) > 1 for p, q in zip(w[1], v[1])) or len(w[2]) != len(v[2]) or any(abs(q / p - 1) > .03 for p, q in zip(w[2], v[2]))]
    if off: print(f'slide {n}: {len(off)} of {len(x)} text boxes moved or changed size: {off[:3]}'); bad += 1
print(f'{"FAIL" if bad else "PASS"} {bad} of {len(a)} slides differ, {sum(map(len, a))} text boxes'); sys.exit(bool(bad))
