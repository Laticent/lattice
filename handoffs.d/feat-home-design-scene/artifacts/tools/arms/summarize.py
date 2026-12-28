#!/usr/bin/env python3
"""Each browser arm: what it broke, on which projects it ran, and which tests failed."""
import re,os,collections
D='/tmp/claude-0/s/295132634508/scratchpad/s2/mut2'
want={l.split('\t')[0]:(l.split('\t')[1],l.rstrip('\n').split('\t')[2]) for l in open(f'{D}/list.tsv')}
status={l.split()[0]:l.strip() for l in open(f'{D}/status.log') if 'exit=' in l}
applied=collections.Counter(); notapplied=collections.Counter()
for l in open(f'{D}/applied.log'):
    n,st=l.split()[:2]
    (applied if st=='applied' else notapplied)[n]+=1
short=lambda t: re.sub(r'^(@\S+ )+','',t)[:70]
bad=[]
for n,(proj,w) in want.items():
    if n not in status: print(n,'NOT RUN'); bad.append(n); continue
    log=re.sub(r'\x1b\[[0-9;]*m','',open(f'{D}/{n}.log').read())
    fails=collections.defaultdict(set)
    for m in re.finditer(r'^\s+✘\s+\d+ \[([\w-]+)\] › \S+ › (.*?)(?: \([\d.]+m?s\))?\s*$',log,re.M):
        fails[short(m.group(2).split(' › ')[-1])].add(m.group(1))
    ok = 'exit=1' in status[n] and applied[n]>0 and notapplied[n]==0 and fails
    if not ok: bad.append(n)
    print(f"{'OK ' if ok else 'BAD'} {status[n]}  applied {applied[n]}x")
    print(f"      want: {w}")
    for t,ps in fails.items(): print(f"      fails: {t}  [{', '.join(sorted(ps))}]")
print(len(want),'arms;',len(bad),'bad:',bad)
