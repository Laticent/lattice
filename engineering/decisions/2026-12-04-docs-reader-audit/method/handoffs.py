
import json, re, sys, os
from html.parser import HTMLParser
from urllib.parse import urlsplit
pages = json.load(open('/workspace/audit/data/pages.json'))
DIST = '/workspace/lattice/docs/dist'
class P(HTMLParser):
    def __init__(s):
        super().__init__(); s.in_main = 0; s.depth = 0; s.links = []; s.cur = None; s.buttons = []; s.inbtn = False; s.btxt = ''
    def handle_starttag(s, tag, attrs):
        a = dict(attrs)
        if tag == 'main': s.in_main += 1
        if tag == 'a' and s.in_main: s.cur = [a.get('href', ''), '']
        if tag == 'button' and s.in_main: s.inbtn = True; s.btxt = a.get('aria-label', '') or ''
    def handle_endtag(s, tag):
        if tag == 'main': s.in_main -= 1
        if tag == 'a' and s.cur: s.links.append(tuple(s.cur)); s.cur = None
        if tag == 'button' and s.inbtn: s.buttons.append(s.btxt.strip()); s.inbtn = False
    def handle_data(s, d):
        if s.cur: s.cur[1] += d
        if s.inbtn: s.btxt += d
def is_github(href):
    # Match the parsed host, not a substring of the whole URL.
    host = urlsplit(href).hostname or ''
    return host == 'github.com' or host.endswith('.github.com')
fam = {}
for p in pages:
    if p['redirect'] or p['family'] in ('internal', 'home', 'app'): continue
    f = DIST + p['path'] + ('index.html' if p['path'].endswith('/') else '')
    html = open(f, encoding='utf8').read()
    ps = P(); ps.feed(html)
    d = fam.setdefault(p['family'], dict(n=0, studio=0, playground=0, pagesStudio=0, pagesPlayground=0, github=0, pagesGithub=0, pdf=0, md=0, texts={}))
    d['n'] += 1
    st = [l for l in ps.links if re.search(r'(^|/)studio/', l[0])]
    pg = [l for l in ps.links if re.search(r'(^|/)playground/', l[0]) and 'playground/v/' not in l[0]]
    gh = [l for l in ps.links if is_github(l[0])]
    d['studio'] += len(st); d['playground'] += len(pg); d['github'] += len(gh)
    d['pagesStudio'] += 1 if st else 0; d['pagesPlayground'] += 1 if pg else 0; d['pagesGithub'] += 1 if gh else 0
    for l in st + pg:
        t = re.sub(r'\s+', ' ', l[1]).strip()[:40]
        d['texts'][t] = d['texts'].get(t, 0) + 1
tot = dict(n=0, pagesStudio=0, pagesPlayground=0, pagesGithub=0)
print('family'.ljust(18), 'n', 'pages→Studio', 'pages→Playground', 'links→GitHub(pages)', sep='\t')
for k, d in fam.items():
    print(k.ljust(18), d['n'], d['pagesStudio'], d['pagesPlayground'], str(d['github']) + ' (' + str(d['pagesGithub']) + ')', sep='\t')
    for t in tot: tot[t] += d[t]
    top = sorted(d['texts'].items(), key=lambda x: -x[1])[:6]
    print('      ', ' | '.join(f'{t} ×{n}' for t, n in top))
print('TOTAL', tot)
