# Mech look, round 4: proportions measured off the user's first ref (height 16):
# chin 14.1, shoulders 13.0 (half width 1.4), waist 10.8 (narrowest), crotch 9.2, knee 5.4, ankle 1.35.
# The torso is one piece from chest to crotch; the legs attach at the hips; each thigh is one big
# shape; slim shins; pointed feet on tiptoe with flared ankle fins. Faces -Y, right hand at -X.
# python3 mech4.py <full|body> <out.png> [scale] [yaw]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector
import fly
from fly import link, smooth
import mech as MC
from mech2 import V, rod, ball, ring, plate, helm, held
from mech3 import loft, limb, suit

TORSO = [  # z, half width, half depth, back shift (+ = behind): an S-curve from the side
    (9.0, 0.32, 0.34, 0.08), (9.3, 0.74, 0.62, 0.12), (9.7, 0.98, 0.74, 0.14), (10.15, 0.9, 0.66, 0.1),
    (10.7, 0.7, 0.56, 0.02), (11.2, 0.8, 0.64, -0.06), (11.7, 0.96, 0.78, -0.13), (12.2, 1.0, 0.8, -0.12),
    (12.6, 0.98, 0.66, -0.02), (12.95, 0.62, 0.42, 0.04), (13.2, 0.3, 0.3, 0.02)]

def mats():
    suit()
    if "shellA" not in fly.M:
        fly.mat("shellA", (0.3, 0.31, 0.33), 0.3, coat=0.5)   # thighs, shins, arms: light grey
        fly.mat("shellB", (0.11, 0.115, 0.125), 0.32, metal=0.2, coat=0.5)  # torso: mid grey

def torso():
    mats()
    loft([(V(0, dy, z), (0, 0, 1), (1, 0, 0), rx, ry) for z, rx, ry, dy in TORSO], "shellB")
    f = V(0, -1, 0)
    # a dark centre panel from the sternum down to the crotch, two thin lights along it
    plate(V(0, -0.86, 11.9), V(0, -0.38, 9.2), 0.62, 0.2, f, V(1, 0, 0), th=0.04, off=0.02, m="suit", tip=0.1, cham=0.5)
    for s in (-1, 1): plate(V(s * 0.22, -0.84, 11.5), V(s * 0.16, -0.62, 10.3), 0.03, 0.03, f, V(1, 0, 0), th=0.02, off=0.03, m="light", cham=0, bevel=0)
    ring(V(0, -0.78, 11.1), 0.1, 0.012, (0, -1, 0)); ball(V(0, -0.8, 11.1), 0.04, "light")
    # white chest plates swept up to the shoulders, a collar
    for s in (-1, 1):
        plate(V(s * 0.3, -0.9, 11.75), V(s * 0.95, -0.6, 12.65), 0.5, 0.55, V(s * 0.35, -1, 0.3), V(0, 0, 1), th=0.05, off=0.02, m="panel", cham=0.5)
        plate(V(s * 0.85, -0.2, 10.1), V(s * 1.0, -0.1, 9.45), 0.5, 0.35, V(s, -0.3, 0), V(0, 1, 0), th=0.04, off=0.05, m="panel", cham=0.5)   # hip flank
    plate(V(0, -0.42, 12.85), V(0, -0.25, 13.2), 0.8, 0.42, V(0, -1, 0.7), V(1, 0, 0), th=0.04, off=0.0, m="suit", cham=0.5)
    # back: dark spine pack, lights, the wing mount on the left
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.62, 11.9)); bp = bpy.context.object; bp.scale = (0.75, 0.3, 1.3); smooth(link(bp, "suit"), 0.06)
    return V(-1.28, 0.02, 12.85), V(1.28, 0.02, 12.85)

def leg(s):
    hip = V(s * 0.62, 0.1, 9.7); knee = V(s * 0.46, -0.08, 5.4); ankle = V(s * 0.4, 0.22, 1.4)
    ball(V(s * 0.92, 0.1, 9.6), 0.32, "suit", (0.7, 1.2, 1.2))                  # dark hip joint pod
    # the thigh: one big shape, full at the top, tapering to the knee
    limb(hip + V(0, 0, 0.25), knee, [(0, 0.5, 0.56, 0.06), (0.07, 0.66, 0.74, 0.08), (0.3, 0.66, 0.7, 0.0),
                                    (0.6, 0.56, 0.6, -0.05), (0.88, 0.44, 0.46, -0.02), (1.0, 0.4, 0.4, 0)], m="shellA", side=(1, 0, 0))
    plate(hip + V(s * 0.05, -0.72, -2.6), knee + V(0, -0.38, 0.4), 0.42, 0.26, V(0, -1, 0), V(1, 0, 0), th=0.04, off=0.0, m="suit", cham=0.5)  # dark recess above the knee
    f = V(0, -1, 0)
    plate(hip + V(s * 0.05, -0.74, -1.0), hip + V(s * 0.1, -0.78, -1.6), 0.03, 0.03, f, V(1, 0, 0), th=0.02, m="light", cham=0, bevel=0)
    ring(hip + V(s * 0.18, -0.8, -1.95), 0.08, 0.01, (0, -1, 0))
    plate(hip + V(s * 0.5, 0.0, -0.9), knee + V(s * 0.38, 0, 1.4), 0.55, 0.3, V(s, 0, 0), V(0, 1, 0), th=0.04, off=0.02, m="panel2", cham=0.5)  # outer seam panel
    # knee: a dark recess, a white cap
    ball(knee, 0.4, "suit", (1, 1, 0.75))
    plate(knee + V(0, -0.38, 0.3), knee + V(0, -0.42, -0.5), 0.5, 0.32, f, V(1, 0, 0), th=0.06, off=0.0, tip=0.12, cham=0.5)
    # shin: slim, a dark front strip, a red-free blue light
    limb(knee, ankle, [(0, 0.38, 0.4, 0), (0.2, 0.38, 0.5, 0.14), (0.42, 0.34, 0.44, 0.12), (0.8, 0.24, 0.26, 0.03), (1.0, 0.19, 0.19, 0)], m="shellA", side=(1, 0, 0))
    plate(knee + V(0, -0.4, -0.6), ankle + V(0, -0.2, 0.7), 0.22, 0.12, f, V(1, 0, 0), th=0.04, off=0.0, m="suit", cham=0.5)
    plate(knee + V(0, -0.47, -0.9), knee + V(0, -0.45, -1.3), 0.03, 0.03, f, V(1, 0, 0), th=0.02, off=0.02, m="light", cham=0, bevel=0)
    # foot on tiptoe: the toe points down to the floor; flared fins out from the ankle
    toe = ankle + V(0, -0.35, -1.4)
    ball(ankle, 0.2, "suit")
    limb(ankle, toe, [(0, 0.2, 0.22, 0), (0.5, 0.18, 0.16, 0), (1.0, 0.06, 0.06, 0)], m="shellA", side=(1, 0, 0))
    plate(ankle + V(0, 0.08, 0.1), ankle + V(0, 0.2, -0.75), 0.3, 0.1, V(0, 1, 0), V(1, 0, 0), th=0.05, m="suit", tip=0.1, cham=0.5)  # heel
    for k in (-1, 1):
        plate(ankle + V(k * 0.12, 0, 0.05), ankle + V(k * 0.95, -0.2, 0.55), 0.36, 0.12, V(0, -1, 0), V(0, 0, 1), th=0.04, m="panel2", tip=0.2, cham=0.5)
    return toe

def arm(sh, s, hand=None):
    elbow = sh + V(s * 0.22, 0.1, -2.0); hand = Vector(hand) if hand else elbow + V(s * 0.12, -0.35, -1.85)
    ball(sh, 0.34, "shellA")
    plate(sh + V(s * 0.1, 0, 0.3), sh + V(s * 0.36, 0, -0.5), 0.5, 0.36, V(s, 0, 0.3), V(0, 1, 0), th=0.04, off=0.26, cham=0.5, m="panel")
    limb(sh, elbow, [(0, 0.26, 0.26, 0), (0.4, 0.24, 0.24, 0), (1.0, 0.17, 0.17, 0)], m="shellA", side=(0, 1, 0))
    ball(elbow, 0.17, "suit")
    limb(elbow, hand, [(0, 0.17, 0.17, 0), (0.3, 0.2, 0.19, 0), (1.0, 0.12, 0.11, 0)], m="suit", side=(0, 1, 0))
    plate(elbow + (hand - elbow) * 0.2, elbow + (hand - elbow) * 0.8, 0.32, 0.22, V(s, -0.3, 0), V(0, 1, 0), th=0.04, off=0.16, m="panel2", cham=0.5)
    ring(elbow + (hand - elbow) * 0.93, 0.13, 0.01, hand - elbow)
    bpy.ops.mesh.primitive_cube_add(size=1, location=hand); h = bpy.context.object; h.scale = (0.17, 0.24, 0.32); smooth(link(h, "suit"), 0.04)
    return hand

def wings_left(root):
    """The ref carries its blades on one side: two long blades, white and dark, floating on field links."""
    r = Vector(root)
    for i, (dx, dy, dz, w, m) in enumerate(((2.2, 1.6, 4.6, 1.0, "panel"), (2.8, 1.2, 1.2, 0.8, "suit"))):
        a = r + V(0.7 + 0.3 * i, 0.4 + 0.3 * i, -0.4 - 1.4 * i); b = a + V(dx, dy, dz)
        plate(a, b, w, 0.36, V(0.4, -1, 0), V(1, 0, 0), th=0.1, m=m, tip=1.0, cham=0.4)
        plate(a + (b - a) * 0.15, a + (b - a) * 0.75, w * 0.4, 0.16, V(0.4, -1, 0), V(1, 0, 0), th=0.05, off=0.1, m="suit" if m == "panel" else "panel2", cham=0.5)
        plate(a + (b - a) * 0.25, a + (b - a) * 0.6, 0.04, 0.04, V(0.4, -1, 0), V(1, 0, 0), th=0.02, off=0.16, m="light", cham=0, bevel=0)
        ring(a, 0.3, 0.022, b - a); ring(a - (b - a).normalized() * 0.3, 0.2, 0.016, b - a)

def build(full=True):
    mats()
    for s in (-1, 1): leg(s)
    shR, shL = torso()
    hR = arm(shR, -1); arm(shL, 1)
    rod(V(0, 0.0, 13.1), V(0, -0.06, 13.8), 0.17, "suit")
    helm(V(0, -0.08, 14.4), 1.02)
    if full:
        wings_left(V(0.4, 0.75, 12.4))
        held("late_cleaver", hR, (-0.75, -0.4, -0.5), 1.0)

STAGES = {"full": lambda: build(True), "body": lambda: build(False)}

if __name__ == "__main__":
    shot, out = sys.argv[1], sys.argv[2]
    scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    yaw = float(sys.argv[4]) if len(sys.argv) > 4 else -20
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    STAGES[shot]()
    lo, hi = MC.ground()
    size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
    fly.studio(sc, target=(lo + hi) / 2, dist=size * 2.0, lens=50, yaw=yaw, pitch=5, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
