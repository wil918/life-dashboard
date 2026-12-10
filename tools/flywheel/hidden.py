# Which parts of the assembled figure are fully hidden behind opaque geometry? Ray test from each part outward.
import sys, math, json, random; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import fly, mech10
sc = fly.reset(); fly.materials(); fly.COL = sc.collection
TAG = {}
def wrap(name):
    f = getattr(mech10, name)
    def g(*a, **k):
        before = set(bpy.data.objects); r = f(*a, **k)
        side = ("L" if a[0] > 0 else "R") if a and isinstance(a[0], (int, float)) else ""
        for o in set(bpy.data.objects) - before: TAG.setdefault(o.name, (name, side))
        return r
    setattr(mech10, name, g)
for n in ("torso", "violin", "frame", "leg", "arm", "details", "muscles", "bust", "head"): wrap(n)
mech10.build(); mech10.pose({})
def clear(m):
    if not m or not m.use_nodes: return False
    p = m.node_tree.nodes.get("Principled BSDF")
    if not p: return False
    return p.inputs["Transmission Weight"].default_value > 0.5 or p.inputs["Alpha"].default_value < 0.9
dg = bpy.context.evaluated_depsgraph_get()
objs = [o for o in bpy.data.objects if o.type in ('MESH', 'CURVE') and not o.hide_render and o.visible_get()]
data = {}
verts, polys, owner = [], [], []
for o in objs:
    e = o.evaluated_get(dg); me = e.to_mesh()
    if me is None or not len(me.polygons): continue
    mw = o.matrix_world
    W = [mw @ v.co for v in me.vertices]
    mats = [s.material for s in o.material_slots]
    pc = [(sum((W[i] for i in p.vertices), Vector()) / len(p.vertices), (mw.to_3x3() @ p.normal).normalized(), p.area, p.material_index) for p in me.polygons]
    opq = []
    for p in me.polygons:
        m = mats[p.material_index] if p.material_index < len(mats) else None
        opq.append(not clear(m))
    data[o.name] = (pc, [m.name if m else "-" for m in mats])
    base = len(verts); verts += W
    for p, ok in zip(me.polygons, opq):
        if ok: polys.append([base + i for i in p.vertices]); owner.append(o.name)
    e.to_mesh_clear()
bvh = BVHTree.FromPolygons(verts, polys, epsilon=0.0)
random.seed(1)
# directions: fibonacci sphere, drop steep-down ones (floor)
N = 80; dirs = []
for i in range(N):
    z = 1 - 2 * (i + 0.5) / N; r = math.sqrt(1 - z * z); a = i * 2.39996
    if z > -0.55: dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
out = []
for name, (pc, mn) in data.items():
    pc = pc if len(pc) <= 150 else random.sample(pc, 150)
    vis = 0; tot = 0; occ = {}
    for c, n, ar, mi in pc:
        tot += 1
        for d in dirs:
            if d.dot(n) <= 0.05: continue
            hit = bvh.ray_cast(c + d * 0.004 + n * 0.002, d, 60)
            if hit[0] is None: vis += 1; break
            w = owner[hit[2]]; occ[w] = occ.get(w, 0) + 1
    o = bpy.data.objects[name]
    pts = [o.matrix_world @ Vector(b) for b in o.bound_box]
    ctr = sum(pts, Vector()) / 8
    out.append(dict(name=name, tag=TAG.get(name, ("?", "")), mats=sorted(set(mn)), vis=vis / max(tot, 1), n=tot, occ=sorted(occ.items(), key=lambda x: -x[1])[:3],
                    ctr=[round(x, 2) for x in ctr], dims=[round(x, 3) for x in o.dimensions]))
for r in out: r["occ"] = [(k, v, TAG.get(k, ("?",""))[0], data[k][1]) for k, v in r["occ"]]
json.dump(out, open("/tmp/hidden.json", "w"), indent=0)
print("objects", len(out), "hidden", sum(1 for r in out if r["vis"] == 0), "mostly", sum(1 for r in out if 0 < r["vis"] < 0.1))
