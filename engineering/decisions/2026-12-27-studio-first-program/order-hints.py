"""Turns the `core2` arm into `c2q` (design C) or `core3` into `c3q` (the takeover). Usage: order-hints.py <arms folder> <graph.json> <2|3>
Moves the first program's 7 files to the top of the head, right after the security policy, at high priority; puts the
preview's files at low priority; and starts the shell after the first slide."""
import json, re, shutil, sys
arms, g, n = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
def closure(entry):
    seen, queue = [], [entry]
    while queue:
        c = queue.pop(0)
        if c in seen or c not in g: continue
        seen.append(c); queue += g[c]['imports']
    return seen
html = open(f'{arms}/core{n}/studio/index.html').read()
client = re.search(r'renderer-url="/([^"]+)"', html).group(1)
entry = next(k for k in g if (g[k].get('facadeModuleId') or '').endswith(f'P9Core{n}.tsx'))
first = list(dict.fromkeys(closure(entry) + closure(client)))
html = re.sub(r'<link rel="modulepreload" href="/([^"]+)">', lambda m: '' if m[1] in first else f'<link rel="modulepreload" fetchpriority="low" href="/{m[1]}">', html)
end = re.search(r'<meta http-equiv="Content-Security-Policy" content="[^"]*">', html).end()
html = html[:end] + ''.join(f'<link rel="modulepreload" fetchpriority="high" href="/{c}">' for c in first) + html[end:]
html = html.replace('<html ', '<html data-p9-gate="slide" ', 1)
shutil.rmtree(f'{arms}/c{n}q', ignore_errors=True); shutil.copytree(f'{arms}/core{n}', f'{arms}/c{n}q')
open(f'{arms}/c{n}q/studio/index.html', 'w').write(html)
