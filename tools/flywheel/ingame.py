# An example in-game build: the mech figure (stage 5 frame, armour modules on) carrying forged weapons.
# The right hand holds the main weapon, the left hand a second one; each would fire its own strikes.
# python3 ingame.py <out.png> [scale] [yaw] [light|dark]
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector, Matrix
import fly, mech11 as M
import build as B
V = Vector
out = sys.argv[1]; scale = float(sys.argv[2]) if len(sys.argv) > 2 else 0.6
yaw = float(sys.argv[3]) if len(sys.argv) > 3 else -30; look = sys.argv[4] if len(sys.argv) > 4 else "dark"
MAIN = os.environ.get("MAIN", "late_rifle"); SECOND = os.environ.get("SECOND", "late_cleaver")
sc = fly.reset(); fly.materials(); fly.COL = sc.collection
M.build()

def marker(p):
    bpy.ops.mesh.primitive_cube_add(size=0.02, location=p); o = bpy.context.object; o.hide_render = True; return o
mk = {s: (marker(M.WRIST(s)), marker(M.WRIST(s) + V((0, 0, -0.4)))) for s in (-1, 1)}
# label anchors on the side facing the fight camera (the right side, s = -1)
ANCH = {"head": M.HEAD + V((-0.1, -0.2, 0.1)), "chest": V((-0.55, -0.45, 11.4)), "core": V((0, -0.5, 8.7)),
        "hub": M.HIP(-1) + V((-0.32, 0.0, -0.05)), "tasset": V((-0.62, -0.55, 5.5)), "greave": V((-0.3, -0.25, 2.7)),
        "foot": M.ANKLE(-1) + V((0, -0.22, -0.75)), "bracer": M.ELBOW(-1) + (M.WRIST(-1) - M.ELBOW(-1)) * 0.45 + V((-0.18, -0.05, 0)),
        "upperarm": M.SHOULDER(-1) + (M.ELBOW(-1) - M.SHOULDER(-1)) * 0.5 + V((-0.25, 0, 0))}
amk = {k: marker(p) for k, p in ANCH.items()}
POSE = {"uarmR": (-28, 4, 0), "farmR": (-62, 0, 0),           # right forearm raised, weapon forward
        "uarmL": (6, -6, 0), "farmL": (-18, 0, 0),             # left arm low, blade carried down and forward
        "thighR": (-10, 3, 0), "shinR": (14, 0, 0), "thighL": (4, -2, 0), "shinL": (2, 0, 0), "pelvis": (0, 0, 8), "chest": (0, 0, -6)}
M.pose(POSE)
bpy.context.view_layer.update()

def weapon(name, s, grip_at=0.9, k=0.55, tilt=0.0):
    w, h = (o.matrix_world.translation.copy() for o in mk[s])
    d = (h - w).normalized(); hand = w + d * 0.32
    before = set(bpy.data.objects); L = B.assemble(B.BUILDS[name]); new = [o for o in bpy.data.objects if o not in before]
    # weapon frame: +x along the weapon, +z its top. Forward is -y, tilted down by `tilt` degrees.
    f = V((0, -math.cos(math.radians(tilt)), -math.sin(math.radians(tilt)))).normalized()
    up = (V((0, 0, 1)) - f * f.z).normalized(); y = up.cross(f)
    R = Matrix(((f.x, y.x, up.x, 0), (f.y, y.y, up.y, 0), (f.z, y.z, up.z, 0), (0, 0, 0, 1)))
    T = Matrix.Translation(hand) @ R @ Matrix.Scale(k, 4) @ Matrix.Translation((-grip_at, 0, 0))
    for o in new:
        if o.parent is None: o.matrix_world = T @ o.matrix_world
    return T @ V((grip_at, 0, 0)), T @ V((L * 0.62, 0, 0))

pts = {k: o.matrix_world.translation.copy() for k, o in amk.items()}
def bb(o):
    cs = [o.matrix_world @ V(c) for c in o.bound_box]
    return sum(cs, V()) / 8, V((min(c.x for c in cs), min(c.y for c in cs), min(c.z for c in cs))), V((max(c.x for c in cs), max(c.y for c in cs), max(c.z for c in cs)))
pts["head"] = bb(bpy.data.objects["head"])[0]
for key, part in (("upperarm", "upperarm"), ("bracer", "forearm"), ("tasset", "thigh"), ("greave", "calf"), ("foot", "foot")):
    pts[key] = bb(M.SHELLS[(part, -1)])[0]
c_, lo_, hi_ = bb(M.SHELLS[("thigh", -1)]); pts["hub"] = V((lo_.x + 0.08, c_.y, hi_.z - 0.5))
pts["tasset"] = pts["tasset"] + V((0, 0, -0.5))
pts["main"] = weapon(MAIN, -1, k=0.62, tilt=-4)[1]
pts["second"] = weapon(SECOND, 1, k=0.62, tilt=38)[1]

target = V((float(os.environ.get("TX", "0")), float(os.environ.get("TY", "-2.4")), 7.4))
fly.studio(sc, target=target, dist=float(os.environ.get("DIST", "13")) * 3.6, lens=90, yaw=yaw, pitch=6, floor_z=0.0)
if look == "dark": M.dark_studio(sc, target)
sc.cycles.samples = int(96 * scale) or 8
sc.cycles.max_bounces = 16; sc.cycles.transmission_bounces = 16; sc.cycles.glossy_bounces = 8
import json
from bpy_extras.object_utils import world_to_camera_view
W_, H_ = int(1800 * scale), int(1200 * scale)
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W_, H_, 100
lab = {k: (world_to_camera_view(sc, sc.camera, p).x * W_, (1 - world_to_camera_view(sc, sc.camera, p).y) * H_) for k, p in pts.items()}
json.dump(lab, open(out + ".json", "w"))
if os.environ.get("NORENDER") != "1": fly.render(sc, out, W_, H_)
