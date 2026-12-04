
import json, re
pages = json.load(open('/workspace/audit/data/pages.json'))
DIST = '/workspace/lattice/docs/dist'
rows = []
fam = {}
for p in pages:
    if p['redirect'] or p['family'] in ('internal', 'home', 'app'): continue
    f = DIST + p['path'] + ('index.html' if p['path'].endswith('/') else '')
    html = open(f, encoding='utf8').read()
    m = re.search(r'<main[\s\S]*</main>', html)
    main = m.group(0) if m else html
    craft = len(re.findall(r'CraftLab', main)) > 0
    ncraft = len(re.findall(r'<astro-island[^>]*CraftLab', main))
    spec = 'class="specimen"' in main
    imgs = [i for i in re.findall(r'<img[^>]*>', main) if not re.search(r'mark|logo|favicon|icon', i)]
    model = bool(re.search(r'class="cw"|data-cw|class="cg|cg-scene|form-diagram|class="fd', main))
    # A <figure> that is not a code frame is a hand-built diagram (the Form model page).
    model = model or (not imgs and bool(re.search(r'<figure(?![^>]*class="[^"]*\bframe\b)', main)))
    demo = p['family'] == 'library-demo'
    kind = 'live slide (Specimen)' if spec else 'live slide (CraftLab)' if craft else 'bespoke demo' if demo else 'diagram' if model else 'image' if imgs else 'none'
    code = len(re.findall(r'<pre', main)); tables = len(re.findall(r'<table', main))
    rows.append(dict(path=p['path'], family=p['family'], show=kind, ncraft=ncraft, imgs=len(imgs), code=code, tables=tables))
    d = fam.setdefault(p['family'], {})
    d[kind] = d.get(kind, 0) + 1
json.dump(rows, open('/workspace/audit/data/showtell.json', 'w'), indent=1)
tot = {}
for k, d in fam.items():
    print(k.ljust(18), d)
    for kk, v in d.items(): tot[kk] = tot.get(kk, 0) + v
print('TOTAL', tot, sum(tot.values()))
print('\nStarlight docs pages with no visual at all:')
for r in rows:
    if r['family'].startswith('docs-') and r['show'] == 'none': print('  ', r['path'], 'code', r['code'], 'tables', r['tables'])
print('\nimage pages:', [r['path'] for r in rows if r['show'] == 'image'])
