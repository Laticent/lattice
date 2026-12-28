import json,sys
D,n=sys.argv[1:3]
for b in('chromium','webkit'):
  for arm in('fix7','main7'):
    print(b,arm)
    for d in (json.loads(l) for l in open(f'{D}/{n}.{b}.{arm}.txt') if l[0]=='{'):
        if 'final' not in d: continue
        X=[x.split(' ') for x in d['log']]
        t1=next(int(a[0]) for a in X if a[1]=='tab1' and a[2]=='typed'); t2=next(int(a[0]) for a in X if a[1]=='tab2' and a[2]=='typed')
        # the edit record: has the tab's word but not the older one, so it cannot be the whole deck sent to the checker
        e=lambda tab,w: next((int(a[0]) for a in X if a[1]==tab and a[2].endswith('file-write') and a[3][0]=='0' and a[3].split(',')[w]!='0'),None)
        o,t=e('tab1',1),e('tab2',2); ok=d['final']=='1,1,1,1'
        print('  ','once ' if ok else 'more ',f'first word saved after {(o-t1)/1000:.1f}; second tab typed after {(t2-t1)/1000:.1f}; second tab saved after', t and f'{(t-t1)/1000:.1f}', '' if t is None else ('tab1 first' if o<t else 'tab2 first'))
