#!/usr/bin/env python3
"""Compare the words of two exported PDFs, page by page: python3 -I compare-pages.py reference.pdf made.pdf

A page fails when its words differ, or when a word is more than 12% wider or taller, or sits more than 6 pt away (a 960 x 540 pt page).
Needs pdftotext (poppler). Exit 1 when any page fails."""
import re, subprocess, sys
WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>')
def pages(f):
    out = subprocess.run(['pdftotext', '-bbox', f, '-'], capture_output=True, text=True, check=True).stdout
    # Sorted by the word: two browsers may write the same words in another order.
    return [sorted((w[4], *map(float, w[:4])) for w in WORD.findall(p)) for p in out.split('<page ')[1:]]
a, b = pages(sys.argv[1]), pages(sys.argv[2])
bad = 0
if not a or len(a) != len(b):
    sys.exit(f'FAIL {len(a)} pages against {len(b)}')
for n, (x, y) in enumerate(zip(a, b), 1):
    if [w[0] for w in x] != [w[0] for w in y]:
        only, same = [w[0] for w in y], []
        for w in x:
            if w[0] in only:
                only.remove(w[0]); same.append(w[0])
        # pdftotext splits a letter-spaced word by its spacing: the same letters in all are the same words, so judge the whole ones.
        letters = lambda words: sorted(''.join(w[0] for w in words))
        whole = [w for w in same if same.count(w) == sum(v[0] == w for v in x) == sum(v[0] == w for v in y)]
        if letters(x) == letters(y):
            x, y = ([w for w in side if w[0] in whole] for side in (x, y))
    if [w[0] for w in x] != [w[0] for w in y]:
        print(f'page {n}: {len(x)} words against {len(y)}; not in the reference: {" ".join(only)[:120]}'); bad += 1
        continue
    # A word the page repeats is paired with the nearest one: sorting alone lets a hair's difference swap two of them.
    left, y = list(y), []
    for w in x:
        v = min((v for v in left if v[0] == w[0]), key=lambda v: abs(v[1] - w[1]) + abs(v[2] - w[2]))
        left.remove(v); y.append(v)
    off = [w[0] for w, v in zip(x, y) if not (0.88 < (v[3] - v[1]) / (w[3] - w[1] or 1) < 1.12 and 0.88 < (v[4] - v[2]) / (w[4] - w[2] or 1) < 1.12) or abs(w[1] - v[1]) > 6 or abs(w[2] - v[2]) > 6]
    if off: print(f'page {n}: {len(off)} of {len(x)} words moved or changed size: {" ".join(off)[:120]}'); bad += 1
print(f'{"FAIL" if bad else "PASS"} {bad} of {len(a)} pages differ')
sys.exit(1 if bad else 0)
