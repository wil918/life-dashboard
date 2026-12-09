# Exploded kit sheet: the mech figure broken into the structural modules it would be built from.
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector, Matrix
from bpy_extras.object_utils import world_to_camera_view
import fly, mech10
from mech10 import V
out = sys.argv[1]; scale = float(sys.argv[2]) if len(sys.argv) > 2 else 0.6
sc = fly.reset(); fly.materials(); fly.COL = sc.collection
# tag every object with the build step that made it, so parts only group with plausible neighbours
TAG = {}
def wrap(name):
    f = getattr(mech10, name)
    def g(*a, **k):
        before = set(bpy.data.objects); r = f(*a, **k)
        side = "L" if (a and isinstance(a[0], (int, float)) and a[0] > 0) else ("R" if a and isinstance(a[0], (int, float)) else "")
        for o in set(bpy.data.objects) - before: TAG.setdefault(o.name, (name, side))
        return r
    setattr(mech10, name, g)
for n in ("torso", "violin", "frame", "leg", "arm", "details", "muscles", "bust", "head"): wrap(n)
mech10.build(); mech10.pose({})
def allowed(name):
    fn, t = TAG.get(name, ("", ""))
    if fn == "head": return ["head"], []
    if fn in ("torso", "violin", "frame", "bust"): return ["pelvis", "chest", "head"], ["waist", "shoulderL", "shoulderR"]
    if fn == "leg": return ["thigh" + t, "shin" + t, "foot" + t], ["hip" + t, "knee" + t, "ankle" + t]
    if fn == "arm": return ["uarm" + t, "farm" + t], ["shoulder" + t, "elbow" + t, "wrist" + t]
    if fn == "muscles": return ["pelvis", "thigh" + t], ["hip" + t]
    if fn == "details": return ["uarm" + t, "farm" + t, "thigh" + t, "shin" + t, "foot" + t], ["elbow" + t, "wrist" + t, "knee" + t, "ankle" + t, "shoulder" + t]
    return list(S), list(J)
S = mech10.SEGS
cut = {m.object.name for ob in bpy.data.objects for m in getattr(ob, "modifiers", []) if m.type == 'BOOLEAN' and m.object}
D = Matrix.Translation((0, 0, -mech10.CHEST_DROP))
lo_shift = None
# the pose grounded the figure; recover that shift from the pelvis line by comparing a known object
def seg_line(k):
    a, b = S[k][2], S[k][3]
    if k in ("chest", "head") or k.startswith(("uarm", "farm")): a, b = D @ a, D @ b
    return a, b
# ground offset: pose() moved everything by -lo; estimate it from the lowest point now (0) vs unposed toe
toe = mech10.ANKLE(1) + V(0, -0.32, -1.35)
g = -(toe.z - 0.0) if False else 0.0
objs = [o for o in bpy.data.objects if o.type in ('MESH', 'CURVE') and o.name not in cut and o.visible_get()]
zmin = min((o.matrix_world @ Vector(c)).z for o in objs for c in o.bound_box)
# unposed lowest point is the toe tip region; pose shifted by -lo so that lowest == 0
lo = min(mech10.ANKLE(1).z - 1.35, 0) ; shift = -lo
def L(k):
    a, b = seg_line(k); return a + V(0, 0, shift), b + V(0, 0, shift)
def dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)); return (a + ab * t - p).length
def centre(ob):
    pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]; return sum(pts, Vector()) / 8, (pts[0] - pts[6]).length
J = {}
for s, t in ((-1, "R"), (1, "L")):
    J["shoulder" + t] = D @ mech10.SHOULDER(s); J["elbow" + t] = D @ mech10.ELBOW(s); J["wrist" + t] = D @ mech10.WRIST(s)
    J["hip" + t] = mech10.HIP(s); J["knee" + t] = mech10.KNEE(s); J["ankle" + t] = mech10.ANKLE(s)
J["waist"] = mech10.WAIST
J = {k: v + V(0, 0, shift) for k, v in J.items()}
group = {}
for o in objs:
    c, size = centre(o)
    segs, joints = allowed(o.name)
    if joints:
        jk = min(joints, key=lambda k: (J[k] - c).length)
        if (J[jk] - c).length < 0.42 and size < 1.3: group[o.name] = "j:" + jk; continue
    group[o.name] = min(segs, key=lambda k: dist(c, *L(k)))
# cutters follow their owners
for ob in bpy.data.objects:
    for m in getattr(ob, "modifiers", []):
        if m.type == 'BOOLEAN' and m.object and ob.name in group: group[m.object.name] = group[ob.name]
OFF = {"pelvis": V(0, 0, 0), "chest": V(0, 0, 1.1), "head": V(0, 0, 2.3)}
for s, t in ((-1, "R"), (1, "L")):
    OFF.update({"uarm" + t: V(s * 1.2, 0, 1.5), "farm" + t: V(s * 2.0, 0, 1.0), "thigh" + t: V(s * 0.9, 0, -0.9),
                "shin" + t: V(s * 1.3, 0, -2.1), "foot" + t: V(s * 1.6, 0, -3.1)})
JP = {"shoulder": ("chest", "uarm"), "elbow": ("uarm", "farm"), "wrist": ("farm", "farm"), "hip": ("pelvis", "thigh"), "knee": ("thigh", "shin"), "ankle": ("shin", "foot")}
def off(gk):
    if gk.startswith("j:"):
        k = gk[2:]
        if k == "waist": return V(0, 0, 0.55)
        base, t = k[:-1], k[-1]; a, b = JP[base]
        oa = OFF[a if a in ("chest", "pelvis") else a + t]; ob_ = OFF[b + t]
        return (oa + ob_) / 2 + V(0, -0.6, 0)        # joints float a little forward, between their parts
    return OFF[gk]
for n, gk in group.items():
    o = bpy.data.objects[n]; o.matrix_world = Matrix.Translation(off(gk)) @ o.matrix_world
bpy.context.view_layer.update()
target = Vector((0, 0, 8.0))
fly.studio(sc, target=target, dist=19.5 * 3.6, lens=90, yaw=float(os.environ.get("YAW", "-18")), pitch=3, floor_z=-4.0)
mech10.dark_studio(sc, target)
sc.cycles.samples = int(96 * scale) or 8
sc.cycles.max_bounces = 12; sc.cycles.transmission_bounces = 12
w, h = int(2400 * scale), int(2000 * scale)
fly.render(sc, out, w, h)
# label anchors: group centres projected to the image
cam = sc.camera; import json
cent = {}
for n, gk in group.items():
    o = bpy.data.objects[n]
    if n in cut: continue
    c, _ = centre(o); cent.setdefault(gk, []).append(c)
lab = {}
for gk, cs in cent.items():
    c = sum(cs, Vector()) / len(cs); p = world_to_camera_view(sc, cam, c)
    lab[gk] = (p.x * w, (1 - p.y) * h)
json.dump(lab, open(out + ".json", "w"))
