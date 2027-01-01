"""A path's outline, shortened for the site: one decimal place, relative steps. At the site's sizes a tenth
of a unit is under 0.04 px. It reads the commands outline-wordmark.py writes: M, L, H, V, Q and Z."""
import re


def compact(d, k=10):
    toks = re.findall(r'[A-Za-z]|-?\d*\.?\d+', d); out = []; i = 0; cmd = None; X = Y = x = y = sx = sy = 0; last = None
    def q(v): return round(v * k)
    def num(v):
        s = f'{v / k:.1f}'.rstrip('0').rstrip('.'); s = re.sub(r'^(-?)0\.', r'\1.', s); return '0' if s in ('-0', '') else s
    def emit(c, vals):
        nonlocal last
        s = '' if c == last and c != 'z' else c
        for j, v in enumerate(vals):
            t = num(v)
            if (j or not s) and t[0] != '-' : s += ' '
            s += t
        out.append(s); last = c
    while i < len(toks):
        if toks[i].isalpha(): cmd = toks[i]; i += 1
        if cmd == 'Z': emit('z', []); x, y = sx, sy; continue
        take = {'M': 2, 'L': 2, 'Q': 4, 'H': 1, 'V': 1, 'C': 6}[cmd]; v = [float(t) for t in toks[i:i + take]]; i += take
        if cmd == 'H': v = [v[0], None]
        if cmd == 'V': v = [None, v[0]]
        nx = x if v[-2] is None else q(v[-2]); ny = y if v[-1] is None else q(v[-1])
        if cmd == 'M':
            out.append(f'M{num(nx)} {num(ny)}'); last = 'M'; sx, sy = nx, ny; cmd = 'L'  # points after a move are lines
        elif cmd in 'LHV':
            if ny == y: emit('h', [nx - x])
            elif nx == x: emit('v', [ny - y])
            else: emit('l', [nx - x, ny - y])
        else:
            r = []
            for j in range(0, take, 2): r += [q(v[j]) - x, q(v[j + 1]) - y]
            emit(cmd.lower(), r)
        x, y = nx, ny
    return ''.join(out)
