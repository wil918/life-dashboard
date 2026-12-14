# Export the figure kit's own parts as the game's frame parts: deck = pelvis, torso = chest, head, strut = thigh bone,
# joint = knee actuator, foot = foot. One mesh each, "frame_<id>", at M size in the game's axes (x forward, y up, z side),
# placed the way the arena expects: deck origin at its top face middle, torso and head at their base, strut/joint along +x from 0, foot hanging below 0.
# python3 export_frame.py <out.glb>
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector as V, Matrix
import kit
out = sys.argv[1]
kit.load(cache=os.environ.get("KITCACHE", "/tmp/kit.blend"))
K, J, SEGS = kit.K, kit.J, kit.M.SEGS
CAP = int(os.environ.get("CAP", "4800"))
CAPS = {"frame_head": 40000, "frame_torso": 24000, "frame_deck": 16000, "frame_foot": 6000}   # the figure is looked at close up: the head and shells keep their shape
cap = lambda name: CAPS.get(name, 9000 if name.startswith("frame_strut") else CAP)
# kit (Z up, front -Y) -> game (x forward, y up, z side; z = -x_kit) -> Blender's exporter axes (x, -z, y)
def game(p): return V((-p.y, p.z, -p.x))
def blender(g): return V((g.x, -g.z, g.y))
def build(name, groups, place):
    """place(points_in_game_axes) -> (offset, scale): vertices become (p - offset) * scale."""
    objs = [o for g in groups for o in K[g].objects]
    pts = [game(o.matrix_world @ V(c)) for o in objs for c in o.bound_box]
    off, sc = place(pts, objs)
    new = []
    for o in objs:
        me = o.data.copy()
        for v in me.vertices: v.co = blender((game(o.matrix_world @ v.co) - off) * sc)
        if o.matrix_world.determinant() < 0: me.flip_normals()
        ob = bpy.data.objects.new(name + "_" + o.name, me); bpy.context.scene.collection.objects.link(ob); new.append(ob)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in new: ob.select_set(True)
    bpy.context.view_layer.objects.active = new[0]; bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name
    full = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    d = ob.modifiers.new("d", "DECIMATE"); d.ratio = min(1, cap(name) / max(full, 1)); d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="d")
    print(name, "tris", sum(len(p.vertices) - 2 for p in ob.data.polygons), "size", [round(x, 2) for x in (max(blender(p).x for p in pts) - min(blender(p).x for p in pts),)])
    return ob
def bounds(pts): return V((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))), V((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
STRUT = 1.25
a, b = SEGS["thighL"][2], SEGS["thighL"][3]
_d = game(b - a).normalized(); _pr = [(game(o.matrix_world @ V(c)) - game(a)).dot(_d) for o in K["thighL"].objects for c in o.bound_box]
U = (STRUT * 1.6) / (max(_pr) - min(_pr))          # kit -> game units: the thigh (a native L strut) is 1.25 at M, so 2.0 at L
NAT = {"thigh": "L", "joint": "L", "foot": "L", "deck": "XL", "torso": "XL", "head": "L"}
def bake(k): return U / kit.SIZE[NAT[k]]            # a part is baked at M size so the game's size step restores its own proportions
f_bone = bake("thigh")
def at(origin_kit): return game(origin_kit)
def leg_part(origin, scale):  # origin in kit space; x along the bone for struts/joints
    return lambda pts, objs: (at(origin), scale)
# strut: origin at the hip end, bone along game +x? the thigh runs down in the kit (-z): rotate that axis onto +x
def along(origin, direction, scale):
    d = game(direction).normalized(); up = V((0, 1, 0)); z = d.cross(up).normalized(); y = z.cross(d)
    R = Matrix(((d.x, d.y, d.z), (y.x, y.y, y.z), (z.x, z.y, z.z)))   # rows: new x, y, z axes
    def place(pts, objs): return ("along", origin, R, scale)
    return place
# the along-the-bone parts need a rotation too: do their vertices by hand
def build_rot(name, groups, origin, direction, scale, shift_min_x=False):
    objs = [o for g in groups for o in K[g].objects]
    d = game(direction).normalized(); up = V((0, 1, 0)) if abs(d.y) < 0.95 else V((1, 0, 0)); zz = d.cross(up).normalized(); yy = zz.cross(d)
    loc = lambda p: V(((p - at(origin)).dot(d), (p - at(origin)).dot(yy), (p - at(origin)).dot(zz))) * scale
    pts = [loc(game(o.matrix_world @ V(c))) for o in objs for c in o.bound_box]
    sx = min(p.x for p in pts) if shift_min_x else 0
    new = []
    for o in objs:
        me = o.data.copy()
        for v in me.vertices: q = loc(game(o.matrix_world @ v.co)); v.co = blender(V((q.x - sx, q.y, q.z)))
        ob = bpy.data.objects.new(name + "_" + o.name, me); bpy.context.scene.collection.objects.link(ob); new.append(ob)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in new: ob.select_set(True)
    bpy.context.view_layer.objects.active = new[0]; bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name
    full = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    dm = ob.modifiers.new("d", "DECIMATE"); dm.ratio = min(1, cap(name) / max(full, 1)); dm.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="d")
    print(name, "x extent", round(max(p.x for p in pts) - min(p.x for p in pts), 2), "y", round(max(p.y for p in pts) - min(p.y for p in pts), 2), "z", round(max(p.z for p in pts) - min(p.z for p in pts), 2))
    return ob
# Every limb part of the figure, armour on, at the figure's true scale (baked at M: U / its native size), so a
# figure built from them in the game has the figure's own proportions. A strut's origin is the joint it hangs
# from (its bone runs along +x to the next joint: BONES gives that length at M); an actuator is centred on its pivot.
STRUTS = {"thigh": ("thighL", "A:thighL", "hipL", "kneeL"), "shin": ("shinL", "A:calfL", "kneeL", "ankleL"),
          "uarm": ("uarmL", "A:upperarmL", "shoulderL", "elbowL"), "farm": ("farmL", "A:forearmL", "elbowL", "wristL")}
BONES = {}
for k, (seg, arm, j0, j1) in STRUTS.items():
    sc = U / kit.SIZE[kit.NATIVE[k]]
    build_rot("frame_strut_" + k, [seg, arm], J[j0], J[j1] - J[j0], sc)
    BONES[k] = (game(J[j1]) - game(J[j0])).length * sc
JOINTS = {"hip": ("j:hipL", "hipL", "kneeL", "thigh"), "knee": ("j:kneeL", "kneeL", "ankleL", "shin"), "ankle": ("j:ankleL", "ankleL", None, "foot"),
          "shoulder": ("j:shoulderL", "shoulderL", "elbowL", "uarm"), "elbow": ("j:elbowL", "elbowL", "wristL", "farm"), "wrist": ("j:wristL", "wristL", None, "farm"), "waist": ("j:waist", "waist", None, "pelvis")}
for k, (grp, j0, j1, own) in JOINTS.items():
    d = J[j1] - J[j0] if j1 else (V((0, 0, -1)) if k != "waist" else V((0, 0, 1)))   # a wrist/ankle points on down the limb, the waist up the body
    build_rot("frame_joint_" + k, [grp], J[j0], d, U / kit.SIZE[kit.NATIVE[own]])
# foot: origin at the ankle, upright (the kit's own axes)
an = J["ankleL"]
build("frame_foot", ["footL", "A:footL"], lambda pts, objs: (at(an), f_bone))
def top_mid(pts, objs, w):  # deck: origin at the top face middle, side-to-side width w
    lo, hi = bounds(pts); return V(((lo.x + hi.x) / 2, hi.y, (lo.z + hi.z) / 2)), w / (hi.z - lo.z)
def top_mid2(pts, objs):
    lo, hi = bounds(pts); return V(((lo.x + hi.x) / 2, hi.y, (lo.z + hi.z) / 2)), bake("deck")
build("frame_deck", ["pelvis"], top_mid2)
def base_mid(pts, objs, h):
    lo, hi = bounds(pts); return V(((lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2)), h / (hi.y - lo.y)
def base_mid2(pts, objs, k):
    lo, hi = bounds(pts); return V(((lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2)), bake(k)
build("frame_torso", ["chest"], lambda p, o: base_mid2(p, o, "torso"))
build("frame_head", ["head"], lambda p, o: base_mid2(p, o, "head"))
import json
def gpts(k): return [game(o.matrix_world @ V(c)) for o in K[k].objects for c in o.bound_box]
plo, phi = bounds(gpts("pelvis")); clo, chi = bounds(gpts("chest")); hlo, hhi = bounds(gpts("head"))
bd, bt, bh = bake("deck"), bake("torso"), bake("head")
cx, cz = (clo.x + chi.x) / 2, (clo.z + chi.z) / 2
hip = game(J["hipL"]); sh = game(J["shoulderL"]); wst = game(J["waist"])
info = {"deck": {"w": (phi.z - plo.z) * bd, "d": (phi.x - plo.x) * bd, "h": (phi.y - plo.y) * bd, "hipY": (hip.y - phi.y) * bd, "hipZ": (abs(hip.z - (plo.z + phi.z) / 2)) * bd, "hipX": (hip.x - (plo.x + phi.x) / 2) * bd},
        "torso": {"h": (chi.y - clo.y) * bt, "w": (chi.z - clo.z) * bt, "shoulderY": (sh.y - clo.y) * bt, "shoulderZ": abs(sh.z - cz) * bt, "shoulderX": (sh.x - cx) * bt},
        "head": {"h": (hhi.y - hlo.y) * bh}, "unit": U, "bones": BONES}
pcx, pcz = (plo.x + phi.x) / 2, (plo.z + phi.z) / 2
info["deck"].update({"waistX": (cx - pcx) * bd, "waistY": (clo.y - phi.y) * bd, "waistJX": (wst.x - pcx) * bd, "waistJY": (wst.y - phi.y) * bd})   # where the chest stands on the pelvis, and the waist pivot
info["torso"].update({"neckX": ((hlo.x + hhi.x) / 2 - cx) * bt, "neckY": (hlo.y - clo.y) * bt})   # where the head sits on the chest
json.dump(info, open(out.replace(".glb", ".json"), "w"), indent=1); print(info)
for o in list(bpy.data.objects):
    if not o.name.startswith("frame_") or "_" in o.name[6:] and not o.name.startswith("frame_") : bpy.data.objects.remove(o)
keep = {"frame_strut_" + k for k in STRUTS} | {"frame_joint_" + k for k in JOINTS} | { "frame_foot", "frame_deck", "frame_torso", "frame_head"}
for o in list(bpy.data.objects):
    if o.name not in keep: bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=False, export_apply=True)
print("wrote", out)
