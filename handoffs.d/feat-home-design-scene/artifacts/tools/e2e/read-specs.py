import json,re,sys,collections
D='/tmp/claude-0/s/295132634508/scratchpad/s2/ev7'; r=json.load(open(f'{D}/{sys.argv[1]}.json'))
c=collections.defaultdict(collections.Counter); bad=[]
def walk(s,f):
    for x in s.get('specs',[]):
        for t in x['tests']:
            st=t['results'][-1]['status'] if t['results'] else 'none'
            c[(f,t['projectName'])][st]+=1
            if st not in('passed','skipped'):
                e=(t['results'][-1].get('errors') or [{}])[0].get('message','') if t['results'] else ''
                bad.append(f"  {st} [{t['projectName']}] {f}: {re.sub(r'@[a-z0-9-]+ ','',x['title'])[:110]}\n     "+re.sub(r'\x1b\[[0-9;]*m','',e).replace('\n',' / ')[:260])
    for k in s.get('suites',[]): walk(k,f)
for s in r['suites']: walk(s,s['file'].split('/')[-1].replace('.spec.ts',''))
by=collections.defaultdict(list)
for (f,p),v in sorted(c.items()): by[f].append(f"{p} {v['passed']}"+(f"+{v['skipped']}skip" if v['skipped'] else '')+(f" FAIL {sum(v.values())-v['passed']-v['skipped']}" if sum(v.values())-v['passed']-v['skipped'] else ''))
tot=collections.Counter()
for v in c.values(): tot.update(v)
for f,l in by.items(): print(f"{f}: {sum(c[k]['passed'] for k in c if k[0]==f)} pass | "+', '.join(l))
print('TOTAL',dict(tot)); print('\n'.join(bad[:30]))
