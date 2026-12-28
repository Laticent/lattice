#!/usr/bin/env python3
"""Contact sheet: sheet.py <out.png> <cols> <cell-width> [--bg=#rrggbb] <label=file> ...
Each picture is scaled to the cell width (never up), with its label above it."""
import sys
from PIL import Image, ImageDraw, ImageFont
out, cols, cw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
items = [a for a in sys.argv[4:] if not a.startswith('--')]
bg = next((a.split('=')[1] for a in sys.argv[4:] if a.startswith('--bg=')), '#f2f2f2')
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 20)
except Exception: font = ImageFont.load_default()
cells = []
for it in items:
    label, f = it.split('=', 1)
    im = Image.open(f).convert('RGB')
    if im.width > cw: im = im.resize((cw, round(im.height * cw / im.width)), Image.LANCZOS)
    cells.append((label, im))
pad, lab = 16, 30
rows = [cells[i:i + cols] for i in range(0, len(cells), cols)]
W = pad + cols * (cw + pad)
H = pad + sum(lab + max(im.height for _, im in r) + pad for r in rows)
sheet = Image.new('RGB', (W, H), bg)
d = ImageDraw.Draw(sheet)
y = pad
for r in rows:
    x = pad
    for label, im in r:
        d.text((x, y), label, fill='#222222' if bg != '#111111' else '#eeeeee', font=font)
        sheet.paste(im, (x, y + lab))
        x += cw + pad
    y += lab + max(im.height for _, im in r) + pad
sheet.save(out)
print(out, sheet.size)
