
import re, json, os, statistics
DIST = '/workspace/lattice/docs/dist'
twins = [l.strip() for l in open('/tmp/twins.txt') if l.strip()]
twins = [t for t in twins if not t.startswith('agents/') and not t.startswith('flags/') and t != 'components.md']
def syll(w):
    w = w.lower(); w = re.sub(r'[^a-z]', '', w)
    if not w: return 0
    c = len(re.findall(r'[aeiouy]+', w))
    if w.endswith('e') and not w.endswith('le') and c > 1: c -= 1
    return max(1, c)
def fam(t):
    if t.startswith('components/'): return 'component'
    if re.match(r'libraries/.+/learn', t): return 'library-learn'
    if re.match(r'plugins/.+/learn', t): return 'plugin-learn'
    if re.match(r'plugins/.+', t): return 'plugin-demo'
    if t in ('libraries.md', 'plugins.md'): return 'hub'
    if t.startswith('craft'): return 'docs-craft'
    if t.startswith('spec/'): return 'docs-spec'
    if t.startswith('model/'): return 'docs-model'
    if t.startswith('typography'): return 'docs-typography'
    if t.startswith('reference/') or 'cheat-sheet' in t: return 'docs-reference'
    if t.startswith('guides/status') or t.startswith('guides/inline'): return 'docs-inline'
    if t.startswith('guides/'): return 'docs-guides'
    if t in ('overview.md', 'introduction.md', 'principles.md', 'story.md'): return 'docs-intro'
    if t == 'getting-started.md': return 'docs-start'
    if t in ('faq.md', 'privacy.md'): return 'docs-faq'
    if t in ('comparison.md',): return 'marketing'
    return 'other'
rows = []
for t in twins:
    s = open(os.path.join(DIST, t), encoding='utf8').read()
    code = len(re.findall(r'```', s)) // 2
    prose = re.sub(r'```[\s\S]*?```', ' ', s)
    prose = '\n'.join(l for l in prose.split('\n') if not l.strip().startswith('|'))
    prose = re.sub(r'`[^`]*`', ' code ', prose)
    prose = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', prose)
    prose = re.sub(r'[#*_>]+', ' ', prose)
    sents = [x for x in re.split(r'(?<=[.!?])\s+|\n{2,}', prose) if len(x.split()) >= 3]
    words = re.findall(r"[A-Za-z][A-Za-z'’-]*", prose)
    if len(words) < 80 or not sents: continue
    sy = sum(syll(w) for w in words)
    asl = len(words) / len(sents)
    fk = 0.39 * asl + 11.8 * (sy / len(words)) - 15.59
    rows.append(dict(path=t, family=fam(t), words=len(words), sentences=len(sents), asl=round(asl, 1), fk=round(fk, 1), code=code, minutes=round(len(s.split()) / 230, 1)))
json.dump(rows, open('/workspace/audit/data/readability.json', 'w'), indent=1)
by = {}
for r in rows: by.setdefault(r['family'], []).append(r)
print('family'.ljust(16), 'n', 'FK median', 'FK min–max', 'words/sentence', 'median words', 'median min')
for k, v in sorted(by.items(), key=lambda kv: statistics.median(x['fk'] for x in kv[1])):
    fks = [x['fk'] for x in v]
    print(k.ljust(16), len(v), round(statistics.median(fks), 1), f"{min(fks)}–{max(fks)}", round(statistics.median(x['asl'] for x in v), 1), int(statistics.median(x['words'] for x in v)), statistics.median(x['minutes'] for x in v), sep='\t')
print()
docs = [r for r in rows if r['family'] != 'component']
for r in sorted(docs, key=lambda r: r['fk'])[:8]: print('easiest', r['fk'], r['asl'], r['path'])
for r in sorted(docs, key=lambda r: -r['fk'])[:10]: print('hardest', r['fk'], r['asl'], r['path'])
for p in ['overview.md', 'introduction.md', 'principles.md', 'story.md', 'getting-started.md', 'faq.md', 'guides/authoring.md', 'guides/cli.md', 'craft.md', 'typography.md', 'model/concepts.md', 'spec/understanding-lfm.md', 'libraries.md', 'plugins.md', 'comparison.md']:
    r = next((x for x in rows if x['path'] == p), None)
    if r: print('key', p.ljust(28), 'FK', r['fk'], 'w/sent', r['asl'], 'words', r['words'], 'min', r['minutes'])
