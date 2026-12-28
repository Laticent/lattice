# Fixed at 22:11 UTC, 28 Dec, with 4 of 12 runs in per build. A line counts as lost when a window or the saved deck lacks it.
import json,sys
from math import comb
def fisher(a,n,b,m):
    k=a+b; t=comb(n+m,k); p=lambda x: comb(n,x)*comb(m,k-x)/t
    return sum(p(x) for x in range(max(0,k-m),min(n,k)+1) if p(x)<=p(a)+1e-12)
def read(f): return [json.loads(l) for l in open(f)]
def lost(d,st): v=d['stages'].get(st); return bool(v) and (any(w['lost'] for w in v['win']) or any(m['lost'] for m in v['md'].values()))
def twice(d,st): v=d['stages'].get(st); return bool(v) and any(w['twice'] for w in v['win'])
main,fix=(read(f'pair/{p}.txt') for p in (4631,4632)); done=[[d for d in s if d['res'] in('right','wrong')] for s in (main,fix)]
print('finished', [f'{len(d)} of {len(s)}' for d,s in zip(done,(main,fix))], 'stopped', [[d.get('error') for d in s if d['res']=='stopped'] for s in (main,fix)])
R='after one reload.'
tests={'END: a line gone for good':lambda d: lost(d,'session over, opened again'),
 'RELOAD: any line missing just after both reload':lambda d: lost(d,'both reloaded'),
 'RELOAD: the line typed just before it is missing':lambda d: any(R in w['lost'] for w in d['stages']['both reloaded']['win']) or any(R in m['lost'] for m in d['stages']['both reloaded']['md'].values()),
 'any whole line doubled at any point':lambda d: any(twice(d,s) for s in d['stages'])}
for k,t in tests.items():
    a,b=[sum(map(t,s)) for s in done]; n,m=map(len,done); print(f'{k}: main {a}/{n}, fix {b}/{m}, p={fisher(a,n,b,m):.2f}')
