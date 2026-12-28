# Reads the reload-only runs (ronly.sh). Rules fixed at 22:28 UTC, 28 Dec, before the first run. Earlier sets are not counted.
#   Two measures: the line typed just before both windows reload is missing after it, and it is still gone at the end.
#   WORSE:   on either measure the fix is higher with p < 0.05. Stop, find the cause, fix it.
#   LEVEL:   on both the fix is at most 3 runs higher (10 points in 30). "No difference seen in 30 runs a side; a small one can't be ruled out."
#   UNCLEAR: anything between. No card; trace the write order instead of adding runs.
#   Lock wait: a likely cause if it is over 100 ms in the middle run, or clearly longer in the runs that lost the line. Then fix it, whatever the counts say.
import json
from math import comb
from statistics import median
R='after one reload.'
def fisher(a,n,b,m):
    k=a+b; t=comb(n+m,k); p=lambda x: comb(n,x)*comb(m,k-x)/t
    return sum(p(x) for x in range(max(0,k-m),min(n,k)+1) if p(x)<=p(a)+1e-12)
def gone(d,st): v=d['stages'][st]; return any(R in w['lost'] for w in v['win']) or any(R in w['lost'] for w in v['md'].values())
raw=[[json.loads(l) for l in open(f'ronly/{p}.txt')] for p in (4641,4642)]; S=[[d for d in s if d['res'] in('right','wrong')] for s in raw]; n,m=map(len,S)
print('finished', n, 'of', len(raw[0]), 'main;', m, 'of', len(raw[1]), 'fix;', 'stopped:', [d.get('error') for s in raw for d in s if d['res']=='stopped'])
worse=level=False; ok=[]
for name,st in (('missing just after the reload','both reloaded'),('gone at the end','session over, opened again')):
    a,b=[sum(gone(d,st) for d in s) for s in S]; p=fisher(a,n,b,m); print(f'{name}: main {a}/{n}, fix {b}/{m}, p={p:.2f}'); worse|=b/m>a/n and p<0.05; ok.append(b/m-a/n<=0.1)
print('VERDICT:', 'WORSE' if worse else 'LEVEL' if all(ok) else 'UNCLEAR')
w=[(d['lock'] or {}).get('got') for d in S[1]]; L=lambda t:[x for x,d in zip(w,S[1]) if gone(d,'both reloaded')==t and isinstance(x,int)]
for t,x in (('all',[x for x in w if isinstance(x,int)]),('line lost',L(True)),('line kept',L(False))): print('lock wait ms,',t+':', 'median',median(x),'max',max(x),'n',len(x)) if x else print(t,'none')
