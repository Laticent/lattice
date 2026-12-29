import json,re,sys,collections
D='/tmp/claude-0/s/295132634508/scratchpad/s2/mut3'; N=sys.argv[1]
r=json.load(open(f'{D}/{N}.json')); plan=json.load(open(f'{D}/plan.json'))
rows=collections.defaultdict(list)
def walk(s,f):
    for x in s.get('specs',[]):
        for t in x['tests']:
            res=t['results'][-1] if t['results'] else {'status':'none'}
            if res['status']=='skipped': continue
            e=(res.get('errors') or [{}])[0].get('message','') if res['status']!='passed' else ''
            e=re.sub(r'\x1b\[[0-9;]*m','',e).strip().split('\n')
            rows[f].append((t['projectName'],res['status'],re.sub(r'@\S+ ','',x['title']),' / '.join(l.strip() for l in e[:4] if l.strip())[:170]))
    for c in s.get('suites',[]): walk(c,f)
for s in r['suites']: walk(s,re.sub(r'.*tmp-mutant-|\.spec\.ts','',s['file']))
app=collections.Counter(open(f'{D}/applied.log').read().split('\n')) if True else {}
bite=0
for a in plan:
    got=rows.get(a['name'],[]); bad=[g for g in got if g[1]!='passed']; na=app.get(a['name']+' NOT-APPLIED',0)
    miss=[p for p in a['projects'] if not any(g[0]==p for g in bad)]
    ok=bool(bad); bite+=ok
    print(('OK  ' if ok else 'BAD ')+a['name'],f"{len(bad)} of {len(got)} fail; applied {app.get(a['name']+' applied',0)}x"+(f' NOT-APPLIED {na}x' if na else '')+(f'; green on {",".join(miss)}' if miss else ''))
    print('      want:',a['want'])
    for p,st,t,e in bad[:4]: print(f'      {st} [{p}] {t[:90]}\n          {e}')
print(f'DONE {bite} of {len(plan)} arms bite; {sum(map(len,rows.values()))} tests run')
