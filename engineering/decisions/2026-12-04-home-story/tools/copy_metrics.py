
import re, json, html
from html.parser import HTMLParser

src = open('/workspace/lattice/docs/dist/index.html', encoding='utf8').read()
m = re.search(r'<main>(.*)</main>', src, flags=re.S)
main = m.group(1)

class T(HTMLParser):
    def __init__(self):
        super().__init__()
        self.out = []
        self.skip = 0
        self.hidden = 0
        self.stack = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        hide = tag in ('script', 'style', 'template', 'astro-island-placeholder') or a.get('aria-hidden') == 'true'
        self.stack.append((tag, hide))
        if hide: self.skip += 1
        if tag in ('p','h1','h2','h3','li','dt','dd','div','section','figcaption','label','legend','a','button','pre','br','span'):
            self.out.append('\n' if tag not in ('span','a') else ' ')
    def handle_endtag(self, tag):
        # pop to matching
        for i in range(len(self.stack)-1, -1, -1):
            if self.stack[i][0] == tag:
                for t, h in self.stack[i:]:
                    if h: self.skip -= 1
                del self.stack[i:]
                break
        if tag in ('p','h1','h2','h3','li','dt','dd','div','section','figcaption','pre'):
            self.out.append('\n')
    def handle_data(self, d):
        if self.skip <= 0:
            self.out.append(d)

def text_of(fragment):
    t = T(); t.feed(fragment)
    s = ''.join(t.out)
    s = html.unescape(s)
    s = re.sub(r'[ \t\r\f\v]+', ' ', s)
    s = re.sub(r'\n\s*\n+', '\n', s)
    return s.strip()

sections = re.split(r'(?=<section)', main)[1:]
names = ['hero', 'rooms', 'brand', 'say-more', 'studio', 'quality', 'next-steps']
texts = {}
for n, s in zip(names, sections):
    texts[n] = text_of(s)
alltext = '\n'.join(texts.values())
open('/workspace/audit-shots/home-visible-copy.txt', 'w', encoding='utf8').write('\n\n'.join(f'### {k}\n{v}' for k, v in texts.items()))

def count(pattern, s=alltext, flags=re.I):
    return len(re.findall(pattern, s, flags))

words = lambda s: len(re.findall(r"[A-Za-z0-9$%'’-]+", s))
print('words per section (server-rendered copy, all journey panels, aria-hidden sketch drawing excluded):')
for k, v in texts.items():
    print(f'  {k:11s} {words(v):5d}')
print('  TOTAL      ', words(alltext))

groups = {
  'brand & product nouns: Lattice': r'\bLattice\b',
  'brand & product nouns: Studio': r'\bStudio\b',
  'brand & product nouns: engine': r'\bengine\b',
  'brand & product nouns: assistant|AI': r'\bassistant\b|\bAI\b',
  'brand & product nouns: layout(s)': r'\blayouts?\b',
  'brand & product nouns: deck(s)|slide(s)': r'\bdecks?\b|\bslides?\b',
  'visitor: you|your|yours': r"\byou\b|\byour\b|\byours\b|\byou’ve\b|\byou'd\b|\byou’d\b",
  'the room: board|client(s)|committee|donor(s)|student(s)|audience|members|people|team|rep(s)': r'\bboard\b|\bclients?\b|\bcommittee\b|\bdonors?\b|\bstudents?\b|\baudience\b|\bmembers\b|\bpeople\b|\bteam\b|\breps?\b',
  'outcome verbs: decide|decision|understand|approve(d)|persuade|win|yes': r'\bdecid\w*|\bdecision\w*|\bunderstand\w*|\bapprov\w*|\bpersuad\w*|\bwins?\b|\bwon\b|\byes\b',
  'time & effort in the visitor life: night|evening|weekend|deadline|late|hours?|minutes?|morning|tonight|tomorrow|Friday|Monday': r'\bnights?\b|\bevenings?\b|\bweekends?\b|\bdeadlines?\b|\blate\b|\bhours?\b|\bminutes?\b|\bmornings?\b|\btonight\b|\btomorrow\b|\bfriday\b|\bmonday\b',
  'feeling: confiden\w+|proud|calm|sure|nervous|afraid|fear|worr\w+|stress\w*|relie\w+|trust\w*|embarrass\w*|dread\w*': r'\bconfiden\w+|\bproud\b|\bcalm\b|\bsure\b|\bnervous\b|\bafraid\b|\bfear\w*|\bworr\w+|\bstress\w*|\brelie[fv]\w*|\btrust\w*|\bembarrass\w*|\bdread\w*',
  'career & life: career|promot\w+|raise|boss|manager|job|home|family|kids|dinner|sleep': r'\bcareer\w*|\bpromot\w+|\braise\b|\bboss\b|\bmanager\w*|\bjob\b|\bhome\b|\bfamily\b|\bkids\b|\bdinner\b|\bsleep\b',
  'proof from people: quotation attributed to a user, a named customer, a number of users': r'\bcustomers? say\b|\btrusted by\b|\bused by\b|\bteams? at\b|\btestimonial',
}
print()
for k, p in groups.items():
    hits = re.findall(p, alltext, re.I)
    print(f'{len(hits):4d}  {k}')
    if 0 < len(hits) <= 12: print('        ->', hits)

# Sentences whose grammatical subject is Lattice / the product, vs you
sents = [s.strip() for s in re.split(r'(?<=[.!?])\s+|\n', alltext) if len(s.strip().split()) >= 3]
prod_subj = [s for s in sents if re.match(r"^(Lattice|The Studio|The engine|The assistant|It names|It grades|An AI assistant|Lattice’s|The look|The design|The standard|Type comes)\b", s)]
you_subj = [s for s in sents if re.match(r"^(You|Your)\b", s)]
imper = [s for s in sents if re.match(r"^(Write|Choose|Pick|Give|Set|Change|Share|Export|Start|See|Open|Make|Ask|Watch|Score|Show|Spend|Get|Read|Look|Want)\b", s)]
room_subj = [s for s in sents if re.match(r"^(The board|Donors|Students|Members|People|Every rep|The team|Executives|Sales|Government|Faculty|Nonprofits|Engineers)\b", s)]
print()
print('sentences (>=3 words):', len(sents))
print('  subject = Lattice / product part:', len(prod_subj))
for s in prod_subj: print('     -', s[:110])
print('  subject = You / Your:', len(you_subj))
for s in you_subj: print('     -', s[:110])
print('  imperative to the visitor (operate the tool):', len(imper))
print('  subject = the room (audience):', len(room_subj))
for s in room_subj: print('     -', s[:110])
