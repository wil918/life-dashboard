# Labels for the in-game build render: body modules on the left, weapons bottom right.
import sys, json
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB"); W, H = im.size
lab = json.load(open(src + ".json")); d = ImageDraw.Draw(im)
FN = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
F, F2 = ImageFont.truetype(FN, int(H * 0.021)), ImageFont.truetype(FN, int(H * 0.0165))
LEFT = [("head", "Sensor cluster · L", "crit and targets"),
        ("chest", "Torso shell · XL", "glass over a chrome frame"),
        ("upperarm", "Strut · M + armour", "outer plate, port showing through"),
        ("bracer", "Strut · M + bracer", "the hand holds the main weapon"),
        ("core", "Hip deck · XL", "reactor feeds both weapons"),
        ("hub", "Hip actuator · L", "flywheel hub as a gyro"),
        ("tasset", "Strut · L + tasset", "armour hinged over the knee"),
        ("greave", "Strut · L + greave", "shin armour, graphite trim"),
        ("foot", "Foot · M", "ends the chain, so it's a leg")]
RIGHT = [("main", "Main weapon: late rifle · M", "right hand; its own stream of strikes"),
         ("second", "Second weapon: late cleaver · M", "left hand; shares the reactor's power")]
col = (120, 160, 220)
def draw(items, tx, x_edge, top, bot, right=False):
    items = sorted(items, key=lambda x: lab[x[0]][1]); n = len(items)
    for i, (k, t, note) in enumerate(items):
        ax, ay = lab[k]; ty = top + (bot - top) * (i + 0.5) / n
        d.line([(ax, ay), (x_edge, ty), (tx if right else tx + W * 0.17, ty)], fill=col, width=max(1, W // 800))
        d.ellipse([ax - 4, ay - 4, ax + 4, ay + 4], fill=(150, 190, 255))
        d.text((tx, ty - H * 0.03), t, fill=(235, 238, 242), font=F)
        d.text((tx, ty + H * 0.006), note, fill=(150, 158, 170), font=F2)
draw(LEFT, W * 0.03, W * 0.21, H * 0.12, H * 0.95)
draw(RIGHT, W * 0.66, W * 0.64, H * 0.62, H * 0.9, right=True)
d.text((W * 0.03, H * 0.03), "An in-game build: stage 5 mech, two forged weapons", fill=(235, 238, 242), font=F)
d.text((W * 0.03, H * 0.03 + H * 0.03), "Frame, armour and weapons are all modules on the same socket system. Side-on, as the fight camera sees it.", fill=(150, 158, 170), font=F2)
im.save(out)
