import json,glob,sys,collections,os
D={}
for f in glob.glob(f'/home/user/feybon/.scratch/p9/{sys.argv[1]}/*.txt'):
    b=os.path.basename(f)[:-4].split('.')
    if len(b)!=3: continue
    L=[json.loads(l) for l in open(f) if l[0]=='{']; D.setdefault((b[0],b[1]),{})[b[2]]=(sum(d['res']=='right' for d in L),len(L),dict(collections.Counter(d['res']+' '+str(d.get('final') or (d.get('error')or'')[:40]) for d in L if d['res']!='right')))
for k in sorted(D):
    for a in ('main7','fix7'):
        if a in D[k]: r=D[k][a]; print(f"{k[0]:18}{k[1]:9}{a:6} {r[0]}/{r[1]} {r[2]}")
