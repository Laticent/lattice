#!/usr/bin/env python3
"""Compare the words of two LibreOffice files: python3 -I compare-odp.py reference.odp made.odp. A slide fails when a paragraph's text differs or is missing."""
import re, sys, zipfile
def slides(f):
    x = zipfile.ZipFile(f).read('content.xml').decode()
    return [sorted(re.sub(r'<[^>]+>|\s+', '', p) for p in re.findall(r'<text:p\b[^>]*>(.*?)</text:p>', s, re.S)) for s in re.findall(r'<draw:page[ >].*?</draw:page>', x, re.S)]
a, b = slides(sys.argv[1]), slides(sys.argv[2])
if len(a) != len(b): sys.exit(f'FAIL {len(a)} slides against {len(b)}')
bad = [n for n, (x, y) in enumerate(zip(a, b), 1) if x != y]
print(f'{"FAIL" if bad else "PASS"} {len(bad)} of {len(a)} slides differ {bad}, {sum(map(len, a))} paragraphs'); sys.exit(bool(bad))
