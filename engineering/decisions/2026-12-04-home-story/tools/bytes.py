
import re
s = open('/workspace/lattice/docs/dist/index.html', encoding='utf8').read()
main = re.search(r'<main>(.*)</main>', s, re.S).group(1)
secs = re.split(r'(?=<section)', main)[1:]
names = ['hero','rooms','brand','say-more','studio','quality','next-steps']
B = lambda x: len(x.encode())
for n, sec in zip(names, secs): print(f'{n:11s} {B(sec):6d} B')
q = secs[5]
ol = re.search(r'<ol role="list".*?</ol>', q, re.S)
print('quality: three cards <ol>:', B(ol.group(0)) if ol else None)
sm = secs[3]
dl = re.search(r'<dl.*?</dl>', sm, re.S)
print('say-more: three beats <dl>:', B(dl.group(0)) if dl else None)
hero = secs[0]
steps = re.search(r'<ol class="wt-steps".*?</ol>', hero, re.S)
print('hero: steps <ol>:', B(steps.group(0)) if steps else None)
ns = secs[6]
print('next steps section:', B(ns))
st = secs[4]
print('studio section:', B(st))
br = secs[2]
sw = re.findall(r'<button[^>]*>.*?</button>', br, re.S)
print('brand: buttons', len(sw), 'bytes', sum(B(x) for x in sw))
rooms = secs[1]
panels = re.findall(r'<div class="journey-panel".*?(?=<div class="journey-panel"|</div></div><p)', rooms, re.S)
print('rooms: panels found', len(panels), [B(p) for p in panels])
print('total main', B(main), 'document', B(s), 'outside main', B(s)-B(main))
