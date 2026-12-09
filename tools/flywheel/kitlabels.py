# Adds module labels with leader lines to the exploded kit render.
import sys, json
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB"); W, H = im.size
lab = json.load(open(src + ".json"))
d = ImageDraw.Draw(im)
try: F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", int(H * 0.0155)); F2 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", int(H * 0.012))
except Exception: F = F2 = ImageFont.load_default()
# (group, side, title, note)
L = [("head", "R", "Sensor cluster · L", "the head; crit and targets"),
     ("j:shoulderL", "R", "Shoulder actuator · M", "ball joint, swing"),
     ("chest", "L", "Torso shell · XL", "glass over chrome frame"),
     ("uarmR", "L", "Strut · M", "upper arm"),
     ("j:elbowR", "L", "Elbow actuator · M", "hinge"),
     ("farmR", "L", "Strut · M + units", "forearm; mount point for a weapon"),
     ("j:wristR", "L", "Wrist actuator · S", "ends in a hand or a grip"),
     ("j:waist", "R", "Waist actuator · L", "segmented column"),
     ("pelvis", "R", "Hip deck · XL", "reactor core inside (capacitor at L)"),
     ("j:hipL", "R", "Hip actuator · L", "ball in socket; flywheel hub as gyro"),
     ("thighL", "R", "Strut · L", "thigh shell with ballast plates and cables"),
     ("j:kneeL", "R", "Knee actuator · L", "axle with pistons"),
     ("shinL", "R", "Strut · L", "calf"),
     ("j:ankleL", "R", "Ankle actuator · M", "ring stack"),
     ("footL", "R", "Foot · M", "ends the chain, so it counts as a leg")]
side = {"L": [x for x in L if x[1] == "L"], "R": [x for x in L if x[1] == "R"]}
for s, items in side.items():
    items = sorted(items, key=lambda x: lab[x[0]][1])
    n = len(items); top, bot = H * 0.08, H * 0.92
    for i, (g, _, title, note) in enumerate(items):
        ax, ay = lab[g]
        ty = top + (bot - top) * (i + 0.5) / n
        tx = W * 0.05 if s == "L" else W * 0.70
        ex = W * 0.25 if s == "L" else W * 0.69
        d.line([(ax, ay), (ex, ty), (tx + (W * 0.20 if s == "L" else 0), ty)], fill=(120, 160, 220), width=max(1, W // 900))
        d.ellipse([ax - 4, ay - 4, ax + 4, ay + 4], fill=(150, 190, 255))
        x0 = tx if s == "R" else tx
        d.text((x0 + (W * 0.005 if s == "R" else 0), ty - H * 0.024), title, fill=(235, 238, 242), font=F)
        d.text((x0 + (W * 0.005 if s == "R" else 0), ty + H * 0.004), note, fill=(150, 158, 170), font=F2)
d.text((W * 0.05, H * 0.025), "Mech figure as a module build: exploded kit", fill=(235, 238, 242), font=F)
d.text((W * 0.05, H * 0.025 + H * 0.022), "Each piece is a structural module (size after the dot). Joints float forward between the parts they connect.", fill=(150, 158, 170), font=F2)
im.save(out)
