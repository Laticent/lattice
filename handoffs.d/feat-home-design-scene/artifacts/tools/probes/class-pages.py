import os,re,collections
root='/home/user/feybon-s2/docs/dist'
want={'ico':r'class="[^"]*(?<![\w-])ico(?![\w-])[^"]*"','bars':r'class="[^"]*(?<![\w-])cnav-toggle-bars(?![\w-])[^"]*"','lab':r'forced-color-adjust:preserve-parent-color','deeper':r'class="[^"]*(?<![\w-])cat-deeper(?![\w-])[^"]*"','trait':r'class="[^"]*(?<![\w-])cat-trait(?![\w-])[^"]*"','ds':r'class="[^"]*(?<![\w-])(ds-[a-z]+|live-frame-tools)(?![\w-])[^"]*"','wt-still':r'class="[^"]*(?<![\w-])wt-still(?![\w-])[^"]*"','st-footdoors':r'class="[^"]*(?<![\w-])st-footdoors(?![\w-])[^"]*"','landing':r'_astro/landing\.[^"]+\.css'}
c=collections.Counter(); app=collections.defaultdict(list); n=0
for d,_,fs in os.walk(root):
    for f in fs:
        if not f.endswith('.html'): continue
        n+=1; p=os.path.join(d,f); t=open(p,encoding='utf8',errors='replace').read(); r=os.path.relpath(p,root)
        for k,rx in want.items():
            if re.search(rx,t):
                c[k]+=1
                if r.startswith(('studio','playground','compose','live','present')): app[k].append(r)
                elif k in('ds','wt-still','st-footdoors'): app[k].append(r)
print(n,'pages',dict(c)); print({k:v[:6] for k,v in app.items()})
