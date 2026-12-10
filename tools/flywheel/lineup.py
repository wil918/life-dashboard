# Lineup sheet: one render per stage at the same camera distance (true scale), cropped to content, labelled.
# python3 lineup.py <out.png> <img:label:sub> ...
import sys
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1]; items = [a.split("|") for a in sys.argv[2:]]
ims = [Image.open(p).convert("RGB") for p, *_ in items]
H = ims[0].height
def crop(im):
    g = im.convert("L").point(lambda v: 255 if v > 40 else 0)
    bb = g.getbbox() or (0, 0, im.width, im.height)
    pad = int(im.width * 0.03)
    return im.crop((max(0, bb[0] - pad), 0, min(im.width, bb[2] + pad), im.height))
cs = [crop(im) for im in ims]
lab = int(H * 0.2)
W = sum(c.width for c in cs)
sheet = Image.new("RGB", (W, H + lab), (5, 5, 6))
d = ImageDraw.Draw(sheet)
def font(px):
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf"):
        try: return ImageFont.truetype(f, px)
        except OSError: pass
    return ImageFont.load_default()
F1, F2 = font(int(H * 0.045)), font(int(H * 0.032))
x = 0
for c, (_, title, sub) in zip(cs, items):
    sheet.paste(c, (x, 0))
    d.line([(x + 14, H + 10), (x + c.width - 14, H + 10)], fill=(60, 66, 76), width=1)
    d.text((x + 14, H + 22), title, fill=(225, 230, 238), font=F1)
    d.text((x + 14, H + 22 + int(H * 0.06)), sub, fill=(140, 150, 165), font=F2)
    x += c.width
sheet.save(out)
print(sheet.size)
