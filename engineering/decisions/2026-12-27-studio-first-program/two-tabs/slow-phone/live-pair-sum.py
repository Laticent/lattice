import json,glob,sys,collections,os
for f in sorted(glob.glob(f'/home/user/feybon/.scratch/p9/{sys.argv[1]}/*-*.txt')):
    L=[json.loads(l) for l in open(f) if l[0]=='{']
    if not L: continue
    print(os.path.basename(f)[:-4],len(L),dict(collections.Counter(d['res'] for d in L)),'refused',sum(d.get('refused',0) for d in L),'same deck',sum(len(set(d.get('decks',[])))==1 for d in L),[d['error'][:80] for d in L if d.get('error')][:3])
    st=collections.OrderedDict()
    for d in L:
        for n,s in d['stages'].items():
            a=st.setdefault(n,[0,0,0,0,[]]); a[0]+=1
            X=s['win']+[x for x in s['md'].values() if isinstance(x,dict)]
            a[1]+=any(x['twice'] for x in X); a[2]+=any(x['lost'] for x in X); a[3]+=any(x['extra'] for x in X); a[4].append(max(abs(x['extra']) for x in X))
    if any(a[1] or a[2] or a[3] for a in st.values()):
        for n,a in st.items(): print(f'    {n}: of {a[0]}, twice {a[1]}, lost {a[2]}, any wrong {a[3]}, extra chars median {sorted(a[4])[len(a[4])//2]} max {max(a[4])}')
