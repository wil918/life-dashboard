# Mech look, round 6: proportions and sectioning measured off the user's figure refs (height 16):
# chin 13.6, shoulders 12.4 (half width ~1.3 with pauldrons), chest 11.2, waist 9.6, crotch 7.9,
# knee 4.5, ankle 1.35, toe 0. Legs are about half the height. A dark frame shows between the
# grey-white plates at every joint: neck, shoulders, elbows, the abdomen, hips, mid-thigh, knees, ankles.
# python3 mech5.py <full|body> <out.png> [scale] [yaw]
import sys, math
sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector
import fly
from fly import link, smooth
import mech as MC
from mech2 import V, rod, ball, ring, plate, helm, held
from mech3 import loft, limb, suit

def mats():
    suit()
    if "shellA" not in fly.M:
        fly.mat("shellA", (0.42, 0.43, 0.45), 0.3, coat=0.5)   # main plates: light grey
        fly.mat("shellB", (0.16, 0.165, 0.175), 0.32, metal=0.2, coat=0.5)  # second tone

def tube(rows, m, scale=1.0):
    return loft([(V(0, dy, z), (0, 0, 1), (1, 0, 0), rx * scale, ry * scale) for z, rx, ry, dy in rows], m)

# the dark frame, crotch to neck (z, half width, half depth, back shift)
CORE = [(7.85, 0.26, 0.26, 0.06), (8.2, 0.7, 0.5, 0.1), (8.7, 0.8, 0.54, 0.12), (9.2, 0.62, 0.44, 0.06),
        (9.6, 0.52, 0.4, 0.02), (10.1, 0.58, 0.44, -0.02), (10.7, 0.76, 0.54, -0.06), (11.3, 0.86, 0.56, -0.06),
        (11.9, 0.84, 0.5, 0.0), (12.4, 0.62, 0.4, 0.04), (12.75, 0.3, 0.28, 0.04)]
# chest plate shell over the frame: full bust from the side, open below the ribs
CHEST = [(10.35, 0.66, 0.5, -0.04), (10.6, 0.82, 0.66, -0.14), (11.05, 0.92, 0.78, -0.26), (11.45, 0.94, 0.74, -0.24),
         (11.9, 0.9, 0.58, -0.08), (12.3, 0.78, 0.46, 0.02), (12.5, 0.56, 0.38, 0.04)]
# pelvis plate shell: round seat behind, high cut at the hips
PELVIS = [(7.82, 0.3, 0.3, 0.06), (8.1, 0.7, 0.6, 0.2), (8.55, 0.82, 0.66, 0.26), (8.95, 0.74, 0.56, 0.14), (9.2, 0.66, 0.48, 0.05)]

def torso():
    mats()
    tube(CORE, "suit")
    tube(CHEST, "shellA")
    tube(PELVIS, "shellA")
    f = V(0, -1, 0)
    # abdomen: the dark frame shows, with three stacked rib bands and a core light
    for i, z in enumerate((9.45, 9.75, 10.05)):
        plate(V(0, -0.42, z), V(0, -0.44, z + 0.2), 0.62 + 0.06 * i, 0.66 + 0.06 * i, f, V(1, 0, 0), th=0.04, off=0.0, m="shellB", cham=0.5)
    ring(V(0, -0.7, 11.0), 0.11, 0.014, (0, -1, 0)); ball(V(0, -0.72, 11.0), 0.045, "light")
    # chest: a centre seam and two upper plates swept up to the shoulders; a dark collar
    plate(V(0, -0.74, 10.5), V(0, -0.7, 11.75), 0.08, 0.08, f, V(1, 0, 0), th=0.03, off=0.0, m="suit", cham=0, bevel=0)
    for s in (-1, 1):
        plate(V(s * 0.25, -0.62, 11.85), V(s * 0.85, -0.38, 12.35), 0.42, 0.36, V(s * 0.3, -1, 0.4), V(0, 0, 1), th=0.04, off=0.02, m="panel", cham=0.5)
        plate(V(s * 0.3, -0.72, 10.45), V(s * 0.62, -0.66, 10.75), 0.03, 0.03, f, V(1, 0, 0), th=0.02, off=0.01, m="light", cham=0, bevel=0)
    plate(V(0, -0.34, 12.5), V(0, -0.22, 12.85), 0.7, 0.36, V(0, -1, 0.7), V(1, 0, 0), th=0.04, off=0.0, m="suit", cham=0.5)
    # pelvis: a white front plate to a point, dark hip skirts on the sides
    plate(V(0, -0.6, 9.1), V(0, -0.36, 7.95), 0.7, 0.16, f, V(1, 0, 0), th=0.04, off=0.0, m="panel", tip=0.1, cham=0.5)
    for s in (-1, 1):
        plate(V(s * 0.86, -0.1, 9.25), V(s * 1.12, 0.05, 8.2), 0.62, 0.42, V(s, -0.2, 0.1), V(0, 1, 0), th=0.05, off=0.06, m="shellB", tip=0.15, cham=0.5)
    # back: a dark spine pack carrying the wing mount
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.58, 11.5)); bp = bpy.context.object; bp.scale = (0.7, 0.28, 1.3); smooth(link(bp, "suit"), 0.06)
    return V(-1.12, 0.04, 12.25), V(1.12, 0.04, 12.25)

def leg(s):
    hip = V(s * 0.5, 0.1, 8.35); knee = V(s * 0.44, -0.02, 4.5); ankle = V(s * 0.38, 0.16, 1.35)
    f = V(0, -1, 0)
    ball(hip, 0.42, "suit")
    # round hip disc on the outside of the hip, ringed
    disc = V(s * 0.9, 0.2, 8.3)
    ball(disc, 0.36, "suit", (0.45, 1, 1)); ring(disc + V(s * 0.12, 0, 0), 0.26, 0.03, (s, 0, 0)); ball(disc + V(s * 0.15, 0, 0), 0.08, "light", (0.4, 1, 1))
    # upper thigh: one big shell, full at the top, with a dark break above the knee
    mid = hip + (knee - hip) * 0.7
    limb(hip + V(0, 0, 0.1), mid, [(0, 0.46, 0.56, 0.06), (0.12, 0.52, 0.64, 0.08), (0.5, 0.48, 0.56, 0.0), (0.9, 0.4, 0.46, -0.03), (1.0, 0.37, 0.42, -0.03)], m="shellA", side=(1, 0, 0))
    limb(mid + V(0, 0, 0.1), knee, [(0, 0.33, 0.36, 0), (1, 0.29, 0.31, 0)], m="suit", side=(1, 0, 0))  # dark frame shows in a thin seam
    limb(mid + V(0, 0, -0.06), knee + V(0, 0, 0.26), [(0, 0.36, 0.41, -0.03), (0.6, 0.34, 0.37, -0.02), (1, 0.3, 0.32, 0)], m="shellA", side=(1, 0, 0))
    # outer thigh armour: a long dark blade plate down the outside
    plate(hip + V(s * 0.47, 0.06, -0.3), mid + V(s * 0.42, 0.06, -0.2), 0.62, 0.32, V(s, 0, 0), V(0, 1, 0), th=0.05, off=0.02, m="shellB", tip=0.1, cham=0.5)
    plate(hip + V(s * 0.5, -0.06, -0.9), hip + V(s * 0.48, -0.08, -1.9), 0.03, 0.03, V(s, 0, 0), V(0, 1, 0), th=0.02, off=0.06, m="light", cham=0, bevel=0)
    ring(hip + V(s * 0.12, -0.6, -1.3), 0.08, 0.01, (0, -1, 0))
    # knee: dark joint, small white cap
    ball(knee, 0.33, "suit", (1, 1, 0.9))
    plate(knee + V(0, -0.3, 0.25), knee + V(0, -0.34, -0.32), 0.34, 0.24, f, V(1, 0, 0), th=0.05, off=0.0, tip=0.1, m="panel", cham=0.5)
    # shin: a long armoured shell, calf full behind, a dark front strip and a light
    sh0 = knee + V(0, 0, -0.3)
    limb(sh0, ankle + V(0, 0, 0.35), [(0, 0.32, 0.36, 0.02), (0.18, 0.34, 0.46, 0.12), (0.45, 0.31, 0.4, 0.1), (0.85, 0.22, 0.24, 0.02), (1.0, 0.2, 0.21, 0)], m="shellA", side=(1, 0, 0))
    plate(sh0 + V(0, -0.37, -0.25), ankle + V(0, -0.22, 0.9), 0.16, 0.1, f, V(1, 0, 0), th=0.03, off=0.0, m="suit", cham=0.5)
    plate(sh0 + V(0, -0.41, -0.45), sh0 + V(0, -0.41, -0.9), 0.03, 0.03, f, V(1, 0, 0), th=0.02, off=0.02, m="light", cham=0, bevel=0)
    # ankle block, foot on tiptoe, heel spike, flared fins
    ball(ankle, 0.2, "suit")
    plate(ankle + V(0, 0, 0.35), ankle + V(0, 0, -0.15), 0.42, 0.42, f, V(1, 0, 0), th=0.3, off=-0.15, m="panel", cham=0.4)
    toe = ankle + V(0, -0.32, -1.35)
    limb(ankle, toe, [(0, 0.2, 0.22, 0), (0.55, 0.17, 0.15, 0), (1.0, 0.05, 0.05, 0)], m="shellA", side=(1, 0, 0))
    plate(ankle + V(0, 0.14, 0.0), ankle + V(0, 0.3, -1.1), 0.22, 0.06, V(0, 1, 0), V(1, 0, 0), th=0.05, m="suit", tip=0.06, cham=0.5)
    for k in (-1, 1):
        plate(ankle + V(k * 0.14, 0.05, 0.1), ankle + V(k * 1.05, -0.05, 0.75), 0.34, 0.1, V(0, -1, 0), V(0, 0, 1), th=0.04, m="panel", tip=0.15, cham=0.5)
    return toe

def arm(sh, s, hand=None):
    elbow = sh + V(s * 0.24, 0.12, -2.05); hand = Vector(hand) if hand else elbow + V(s * 0.08, -0.28, -2.0)
    f = V(0, -1, 0)
    ball(sh, 0.3, "suit")
    # blocky pauldron: two stacked plates
    plate(sh + V(s * 0.05, 0, 0.42), sh + V(s * 0.32, 0, -0.7), 0.7, 0.5, V(s, 0, 0.25), V(0, 1, 0), th=0.06, off=0.22, m="shellA", cham=0.45)
    plate(sh + V(s * 0.2, -0.02, -0.35), sh + V(s * 0.34, 0, -0.85), 0.5, 0.42, V(s, 0, 0.1), V(0, 1, 0), th=0.05, off=0.3, m="panel", cham=0.45)
    limb(sh, elbow, [(0, 0.22, 0.22, 0), (0.5, 0.2, 0.2, 0), (1.0, 0.16, 0.16, 0)], m="suit", side=(0, 1, 0))
    limb(sh + (elbow - sh) * 0.35, sh + (elbow - sh) * 0.85, [(0, 0.25, 0.25, 0), (1, 0.21, 0.21, 0)], m="shellB", side=(0, 1, 0))
    ball(elbow, 0.17, "suit")
    # forearm gauntlet: a long light plate shell, a ring at the wrist
    limb(elbow + (hand - elbow) * 0.1, elbow + (hand - elbow) * 0.86, [(0, 0.2, 0.2, 0), (0.25, 0.25, 0.24, 0), (1, 0.17, 0.16, 0)], m="shellA", side=(0, 1, 0))
    plate(elbow + (hand - elbow) * 0.15, elbow + (hand - elbow) * 0.75, 0.3, 0.2, V(s, -0.2, 0), V(0, 1, 0), th=0.04, off=0.2, m="panel", cham=0.5)
    ring(elbow + (hand - elbow) * 0.9, 0.13, 0.012, hand - elbow)
    bpy.ops.mesh.primitive_cube_add(size=1, location=hand); h = bpy.context.object; h.scale = (0.16, 0.24, 0.34); smooth(link(h, "suit"), 0.04)
    return hand

def wings_left(root):
    r = Vector(root)
    for i, (dx, dy, dz, w, m) in enumerate(((2.2, 1.6, 4.4, 1.0, "panel"), (2.8, 1.2, 1.2, 0.8, "suit"))):
        a = r + V(0.7 + 0.3 * i, 0.4 + 0.3 * i, -0.4 - 1.4 * i); b = a + V(dx, dy, dz)
        plate(a, b, w, 0.36, V(0.4, -1, 0), V(1, 0, 0), th=0.1, m=m, tip=1.0, cham=0.4)
        plate(a + (b - a) * 0.15, a + (b - a) * 0.75, w * 0.4, 0.16, V(0.4, -1, 0), V(1, 0, 0), th=0.05, off=0.1, m="suit" if m == "panel" else "panel2", cham=0.5)
        plate(a + (b - a) * 0.25, a + (b - a) * 0.6, 0.04, 0.04, V(0.4, -1, 0), V(1, 0, 0), th=0.02, off=0.16, m="light", cham=0, bevel=0)
        ring(a, 0.3, 0.022, b - a)

def build(full=True):
    mats()
    for s in (-1, 1): leg(s)
    shR, shL = torso()
    hR = arm(shR, -1); arm(shL, 1)
    rod(V(0, 0.02, 12.6), V(0, -0.04, 13.3), 0.2, "suit")
    helm(V(0, -0.08, 14.1), 1.22)
    if full:
        wings_left(V(0.4, 0.7, 12.0))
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
    fly.studio(sc, target=(lo + hi) / 2, dist=size * 3.6, lens=90, yaw=yaw, pitch=5, floor_z=0.0)
    sc.cycles.samples = int(48 * scale) or 8
    fly.render(sc, out, int(1000 * scale), int(1400 * scale))
