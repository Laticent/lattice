
#!/usr/bin/env python3
"""Contact sheet: python3 sheet.py out.jpg cols thumbW 'label|path' ..."""
import sys
from PIL import Image, ImageDraw, ImageFont

def font(size, bold=False):
    for p in (['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'] if bold else []) + ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/opentype/inter/Inter-Regular.otf']:
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            pass
    return ImageFont.load_default()

def main():
    out, cols, tw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    items = [a.split('|', 1) for a in sys.argv[4:]]
    pad, lab = 14, 30
    thumbs = []
    for label, path in items:
        try:
            im = Image.open(path).convert('RGB')
        except Exception as e:
            im = Image.new('RGB', (tw, int(tw * 0.6)), (240, 230, 230))
        h = int(im.height * tw / im.width)
        thumbs.append((label, im.resize((tw, h), Image.LANCZOS)))
    rows = [thumbs[i:i + cols] for i in range(0, len(thumbs), cols)]
    row_h = [max(t[1].height for t in r) + lab + pad for r in rows]
    W = cols * (tw + pad) + pad
    H = sum(row_h) + pad
    sheet = Image.new('RGB', (W, H), (250, 248, 244))
    d = ImageDraw.Draw(sheet)
    f = font(15, True)
    y = pad
    for r, rh in zip(rows, row_h):
        x = pad
        for label, im in r:
            d.text((x, y), label, fill=(40, 34, 28), font=f)
            sheet.paste(im, (x, y + lab - 6))
            d.rectangle([x, y + lab - 6, x + im.width - 1, y + lab - 6 + im.height - 1], outline=(190, 180, 165))
            x += tw + pad
        y += rh
    sheet.save(out, quality=82)
    print(out, sheet.size)

main()
