#!/usr/bin/env python3
"""Compare the words two builds drew on the phone: python3 -I sizes.py reference-sizes.json made-sizes.json. A word fails when its box is more than 3% taller or wider, or sits more than 4 slide px away."""
import json, sys
a, b = (json.load(open(f)) for f in sys.argv[1:3]); bad = 0
for k in a:
    if k == 'lineBoxes': continue
    x, y = a[k], b.get(k, [])
    if [[w[0] for w in s] for s in x] != [[w[0] for w in s] for s in y]: print(f'{k}: the words differ ({[len(s) for s in x]} against {[len(s) for s in y]})'); bad += 1; continue
    off = [(n, w[0], w[1:], v[1:]) for n, (s, t) in enumerate(zip(x, y), 1) for w, v in zip(s, t) if any(abs(p - q) > 4 for p, q in zip(w[1:3], v[1:3])) or not all(0.97 < q / p < 1.03 or abs(p - q) < 1 for p, q in zip(w[3:], v[3:]))]
    total = sum(map(len, x)); print(f'{k}: {len(off)} of {total} words differ on slides {sorted({o[0] for o in off})[:12]}', *off[:2]); bad += bool(off)
sys.exit(1 if bad else 0)
