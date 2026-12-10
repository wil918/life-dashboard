# One kit of modules: the mech figure's parts (baked, grouped by the structural module they are) and the
# weapon modules, placed anywhere with a matrix. Sizes S/M/L/XL scale everything the same way.
#   import kit; kit.load()      -> builds the figure once, bakes it into hidden collections
#   kit.inst(key, Mx)           -> a placed copy (collection instance) of a figure part
#   kit.chain(segs, base, P)    -> figure segments posed root to tip like the figure's pose()
#   kit.spine(F, items, size)   -> a weapon spine (grip, modules, side mounts, head) along frame F's +x
import sys, os, math; sys.path.insert(0, "/home/user/fly")
import bpy
from mathutils import Vector, Matrix, Euler
import fly, proto
import mech11 as M
import limbs_armour as LA
import build as B
V = Vector

SIZE = {"S": 0.7, "M": 1.0, "L": 1.6, "XL": 2.5}
# the size each figure part was modelled at (kit sheet): thigh and calf are struts L, arms struts M, ...
NATIVE = {"pelvis": "XL", "chest": "XL", "head": "L", "thigh": "L", "shin": "L", "foot": "L", "uarm": "M", "farm": "M",
          "hip": "L", "knee": "L", "ankle": "M", "shoulder": "M", "elbow": "M", "wrist": "S", "waist": "L"}
JOWN = {"hip": "thigh", "knee": "shin", "ankle": "foot", "shoulder": "uarm", "elbow": "farm", "wrist": "farm", "waist": "pelvis"}
AOWN = {"thigh": "thigh", "calf": "shin", "foot": "foot", "upperarm": "uarm", "forearm": "farm"}
TAG, K, OWNER, J = {}, {}, {}, {}
OC = os.environ.get("OC") == "1"     # overclocked skin on weapon modules (graphite panels, clear windows)
SEGS = M.SEGS

def T(v): return Matrix.Translation(V(v))
def S(k): return Matrix.Scale(k, 4)
def R(rx=0, ry=0, rz=0): return Euler((math.radians(rx), math.radians(ry), math.radians(rz)), 'XYZ').to_matrix().to_4x4()
def frame(o, x, z):
    """Right-handed frame: origin o, local x along x, local z as close to z as it can be."""
    x = V(x).normalized(); y = V(z).cross(x).normalized(); z = x.cross(y)
    return Matrix(((x.x, y.x, z.x, o[0]), (x.y, y.y, z.y, o[1]), (x.z, y.z, z.z, o[2]), (0, 0, 0, 1)))

def _wrap(mod, name, tag):
    f = getattr(mod, name)
    def g(*a, **kw):
        before = set(bpy.data.objects); r = f(*a, **kw)
        side = ("L" if a[0] > 0 else "R") if a and isinstance(a[0], (int, float)) else ""
        for o in set(bpy.data.objects) - before:     # tagged on the object itself: names get reused after deletes
            if "kit_tag" not in o: o["kit_tag"] = tag; o["kit_side"] = side
        return r
    setattr(mod, name, g)

def _dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)); return (a + ab * t - p).length

def _group(ob):
    fn, t = ob.get("kit_tag", ""), ob.get("kit_side", "")
    pts = [ob.matrix_world @ V(c) for c in ob.bound_box]; c = sum(pts, V()) / 8; size = (pts[0] - pts[6]).length
    if fn.startswith("A:"): return fn + t
    if fn == "head": return "head"
    if fn == "frame": segs, joints = list(SEGS), list(J)            # the chrome skeleton runs through the limbs too
    elif fn in ("torso", "violin", "bust"): segs, joints = ["pelvis", "chest", "head"], ["waist", "shoulderL", "shoulderR"]
    elif fn == "leg": segs, joints = ["thigh" + t, "shin" + t, "foot" + t], ["hip" + t, "knee" + t, "ankle" + t]
    elif fn == "arm": segs, joints = ["uarm" + t, "farm" + t], ["shoulder" + t, "elbow" + t, "wrist" + t]
    elif fn == "muscles": segs, joints = ["pelvis", "thigh" + t], ["hip" + t]
    elif fn == "details": segs, joints = ["uarm" + t, "farm" + t, "thigh" + t, "shin" + t, "foot" + t], ["elbow" + t, "wrist" + t, "knee" + t, "ankle" + t, "shoulder" + t]
    else: segs, joints = list(SEGS), list(J)
    if joints:
        jk = min(joints, key=lambda k: (J[k] - c).length)
        if (J[jk] - c).length < 0.42 and size < 1.3: return "j:" + jk
    # long parts (bones, cables) go with the segment that both their ends lie along, not just their middle
    ext = [max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3)]; ax = ext.index(max(ext))
    srt = sorted(pts, key=lambda p: p[ax])               # the 4 corners at each end of the box (it may be rotated)
    e0 = sum(srt[:4], V()) / 4; e1 = sum(srt[4:], V()) / 4
    score = lambda k: _dist(c, SEGS[k][2], SEGS[k][3]) + (_dist(e0, SEGS[k][2], SEGS[k][3]) + _dist(e1, SEGS[k][2], SEGS[k][3]) if max(ext) > 1.2 else 0)
    return min(segs, key=score)

def _owner(key):
    if key in SEGS: return key
    pre, rest = key[:2], key[2:]
    t = rest[-1] if rest[-1] in "LR" and rest[:-1] in (JOWN if pre == "j:" else AOWN) else ""
    base = rest[:-1] if t else rest
    return (JOWN if pre == "j:" else AOWN)[base] + t

def _reopen(path):
    bpy.ops.wm.open_mainfile(filepath=path)
    sc = bpy.context.scene; fly.COL = sc.collection
    have = {m.name: m for m in bpy.data.materials}
    fly.M.clear(); fly.materials(); fly.M.update(have)
    M._segs()
    for s, t in ((-1, "R"), (1, "L")):
        J.update({"shoulder" + t: M.SHOULDER(s), "elbow" + t: M.ELBOW(s), "wrist" + t: M.WRIST(s),
                  "hip" + t: M.HIP(s), "knee" + t: M.KNEE(s), "ankle" + t: M.ANKLE(s)})
    J["waist"] = M.WAIST
    for c in bpy.data.collections:
        if c.name.startswith("K:"): K[c.name[2:]] = c
    for g in K: OWNER[g] = _owner(g)
    return K

def load(armour=True, cache=None):
    """Build and bake the figure into the kit; with cache, reuse a saved bake (much faster)."""
    cache = cache or os.environ.get("KITCACHE")
    if cache and os.path.exists(cache): return _reopen(cache)
    sc = fly.reset(); fly.materials(); fly.COL = sc.collection
    M.ARMOUR = armour
    for n in ("torso", "violin", "frame", "leg", "arm", "details", "muscles", "bust", "head"): _wrap(M, n, n)
    for n in AOWN: _wrap(LA, n, "A:" + n)
    M.build(); M._segs()
    for s, t in ((-1, "R"), (1, "L")):
        J.update({"shoulder" + t: M.SHOULDER(s), "elbow" + t: M.ELBOW(s), "wrist" + t: M.WRIST(s),
                  "hip" + t: M.HIP(s), "knee" + t: M.KNEE(s), "ankle" + t: M.ANKLE(s)})
    J["waist"] = M.WAIST
    bpy.context.view_layer.update()
    cut = {m.object.name for ob in bpy.data.objects for m in getattr(ob, "modifiers", []) if m.type == 'BOOLEAN' and m.object}
    objs = [o for o in bpy.data.objects if o.type in ('MESH', 'CURVE') and o.name not in cut and not o.hide_render]
    grp = {o.name: _group(o) for o in objs}
    root = bpy.data.collections.new("KIT"); sc.collection.children.link(root)
    dg = bpy.context.evaluated_depsgraph_get()
    baked = []
    for o in objs:
        g = grp[o.name]
        if g not in K:
            K[g] = bpy.data.collections.new("K:" + g); root.children.link(K[g])
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        me.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0: me.flip_normals()
        nob = bpy.data.objects.new(o.name + "~", me); K[g].objects.link(nob); baked.append(nob)
    keep = set(baked)
    for o in list(bpy.data.objects):
        if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
    sc.view_layers[0].layer_collection.children["KIT"].exclude = True
    for g in K: OWNER[g] = _owner(g)
    if cache:
        for m in bpy.data.materials: m.use_fake_user = True
        bpy.ops.wm.save_as_mainfile(filepath=cache)
    return K

# ---------- placing figure parts ----------
def inst(key, Mx, name=None):
    e = bpy.data.objects.new(name or "I:" + key, None)
    e.instance_type = 'COLLECTION'; e.instance_collection = K[key]
    fly.COL.objects.link(e); e.matrix_world = Mx
    return e

def scale_of(key, size):
    """Factor that turns a figure part from its modelled size into `size`."""
    o = OWNER.get(key, key); base = o[:-1] if o[-1] in "LR" else o
    return SIZE[size] / SIZE[NATIVE[base]]

def chain(segs, base, P=None, armour=True, joints=True, skip=()):
    """Place figure segments posed root to tip. base maps the figure's rest space into the world;
    P = {segment: (rx, ry, rz)} degrees about rest axes at the segment's joint (as the figure's pose())."""
    P = P or {}; W = {}
    def world(k):
        if k in W: return W[k]
        par, piv, _, _ = SEGS[k]
        loc = T(piv) @ R(*P.get(k, (0, 0, 0))) @ T(-piv)
        if k == "chest" and "pelvis" in segs: loc = T((0, 0, -M.CHEST_DROP)) @ loc
        W[k] = (world(par) if par in segs else base) @ loc
        return W[k]
    for k in segs: world(k)
    for g, o in OWNER.items():
        if o in segs and g not in skip and (armour or not g.startswith("A:")) and (joints or not g.startswith("j:")):
            inst(g, W[o])
    return W

def rest_frame(seg):
    """The segment's rest frame: origin at its joint, x down its line, z toward the figure's front."""
    _, piv, a, b = SEGS[seg]
    return frame(piv, b - a, V((0, -1, 0)) if abs((b - a).normalized().y) < 0.9 else V((0, 0, 1)))

def mount(seg, F, size=None, k=None):
    """base matrix that puts segment `seg`'s rest frame onto world frame F (x = along the part, z = its front)."""
    k = k or (scale_of(seg, size) if size else 1.0)
    return F @ S(k) @ rest_frame(seg).inverted()

def joint_at(key):
    jn = key[2:]; return J[jn]

# ---------- weapon modules ----------
def _bake(new, key):
    bpy.ops.object.select_all(action='DESELECT')
    for o in new: o.select_set(True)
    bpy.context.view_layer.objects.active = new[0]
    bpy.ops.object.convert(target='MESH')
    kids = list(bpy.context.selected_objects)
    for o in kids: o.matrix_world = o.matrix_world.copy()
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.context.view_layer.objects.active = kids[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    for o in list(bpy.data.objects):
        if o.type == 'EMPTY' and o.name not in fly.COL.objects and not o.users_collection: bpy.data.objects.remove(o)
    proto._cache[key] = me
    return me

def joint_mesh(stage):
    key = ("bellows", stage)
    if key in proto._cache: return proto._cache[key]
    before = set(bpy.data.objects); B.joint(0.0, stage)
    return _bake([o for o in bpy.data.objects if o not in before], key)

def obj(me, Mx, name="m"):
    ob = bpy.data.objects.new(name, me); fly.COL.objects.link(ob); ob.matrix_world = Mx; return ob

def wmod(kind, stage, F, k=1.0):
    """A weapon module at frame F (x along its axis, z its top), natural size × k."""
    me = proto.proto_oc(kind, stage) if OC else proto.proto(kind, stage)
    return obj(me, F @ S(k), f"{kind}{stage}")

def rod(a, b, r, m="metal"): return M.rod(V(a), V(b), r, m)

SPAN = {k: v / B.S for k, v in B.SPAN.items()}       # spine module lengths at natural size
SPAN.update({"capacitor": 1.64, "lens": 1.2, "prism": 1.5, "magnet": 1.4})
FACE = {"top": V((0, 0, 1)), "bottom": V((0, 0, -1)), "near": V((0, -1, 0)), "far": V((0, 1, 0))}

def spine(F, items, size="M", js=5):
    """A weapon spine at world frame F (origin at the butt, +x toward the tip, +z its top), at `size`.
    items: ("grip", kind, st) | ("mod", kind, st, sides[, size]) | ("head", kind, st, scale[, size]) | ("gap", length) | ("hook", name)
    sides as in build.BUILDS: (face, kind, st, scale, offset). Each item may carry its own size; joints take the smaller.
    Returns {"mods": [frames at module centres], "units": [their scale], "hooks": {name: frame}, "end": frame, "length": world length}."""
    x = 0.0; mods, units, hooks = [], [], {}; uprev = None
    def at(xx, y=0.0, z=0.0): return F @ T((xx, y, z))
    for it in items:
        kind = it[0]
        if kind == "grip":
            u = SIZE[it[3]] if len(it) > 3 else SIZE[size]
            wmod(it[1], it[2], at(x), u); x += B.GRIP_L[it[1]] * u; uprev = u
        elif kind in ("mod", "head"):
            u = SIZE[it[4]] if len(it) > 4 else SIZE[size]
            uj = min(u, uprev or u)
            obj(joint_mesh(js), at(x) @ S(uj), "joint"); x += 0.4 * uj
            if kind == "mod":
                span = B.SPAN.get(it[1], 0.9) * u; c = x + span / 2
                wmod(it[1], it[2], at(c), B.S * u); mods.append(at(c)); units.append(u)
                for face, sk, ss, sc, off in (it[3] if len(it) > 3 else []):
                    d = FACE[face]
                    rod(at(c, *(d * 0.2 * u).yz).translation, at(c, *(d * (off - 0.12) * u).yz).translation, 0.06 * u, "metal")
                    rod(at(c, *(d * 0.26 * u).yz).translation, at(c, *(d * 0.32 * u).yz).translation, 0.1 * u, "dark")
                    wmod(sk, ss, at(c, *(d * off * u).yz), sc * u)
                x += span
            else:
                hs = it[3] if len(it) > 3 else 1.0
                wmod(it[1], it[2], at(x), hs * u)
                x += (proto.HY.LEN.get(it[1]) or proto.HD.LEN[it[1]]) * hs * u
            uprev = u
        elif kind == "gap":
            x += it[1]
        elif kind == "hook":
            hooks[it[1]] = at(x)
    return {"mods": mods, "units": units, "hooks": hooks, "end": at(x), "length": x}

def field(F, kind, st, k, h, rings=3):
    """A module floating on a field link above frame F's origin (local +z), with light rings."""
    wmod(kind, st, F @ T((0, 0, h)), k)
    for i in range(rings):
        z = 0.35 * h + i * (0.45 * h) / max(1, rings - 1)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.1 * h + i * 0.03 * h, minor_radius=0.006 * h, major_segments=48, minor_segments=8)
        t = bpy.context.object; fly.link(t, "light"); t.matrix_world = F @ T((0, 0, z))

def lightring(Mx, R_, r):
    bpy.ops.mesh.primitive_torus_add(major_radius=R_, minor_radius=r, major_segments=64, minor_segments=8)
    t = bpy.context.object; fly.link(t, "light"); t.matrix_world = Mx; return t

def _corners(o, Mx=None):
    Mx = Mx if Mx is not None else o.matrix_world
    if o.type == 'EMPTY' and o.instance_type == 'COLLECTION' and o.instance_collection:
        for c in o.instance_collection.all_objects: yield from _corners(c, Mx @ c.matrix_world)
    elif o.type == 'MESH':
        for c in o.bound_box: yield Mx @ V(c)

def bounds():
    kit = set(bpy.data.collections["KIT"].all_objects) if "KIT" in bpy.data.collections else set()
    pts = [p for o in fly.COL.objects if o not in kit and o.type in ('MESH', 'EMPTY') for p in _corners(o)]
    lo = V((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = V((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi

def ground(z=0.0):
    """Move everything placed so its lowest point sits at z."""
    lo, hi = bounds(); d = z - lo.z
    kit = set(bpy.data.collections["KIT"].all_objects)
    for o in fly.COL.objects:
        if o not in kit and o.parent is None and o.type in ('MESH', 'EMPTY', 'CURVE'): o.matrix_world = T((0, 0, d)) @ o.matrix_world
    return lo + V((0, 0, d)), hi + V((0, 0, d))

def centre(key):
    """Rest-space bounding box centre and size of a figure part."""
    pts = [p for o in K[key].all_objects for p in _corners(o)]
    lo = V((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = V((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return (lo + hi) / 2, hi - lo

def limb(segs, p0, dirs, fronts, k=1.0, armour=True):
    """Place figure segments end to end by aiming each one: segs[i] runs from the previous joint along dirs[i],
    its front (the side that faced forward on the figure) turned toward fronts[i]. Returns world matrices per segment."""
    W = {}; p = V(p0)
    for seg, d, f in zip(segs, dirs, fronts):
        _, piv, a, b = SEGS[seg]
        Fr = rest_frame(seg)
        Rr = Fr.to_3x3().to_4x4()
        Rt = frame((0, 0, 0), d, f).to_3x3().to_4x4()
        W[seg] = T(p) @ Rt @ S(k) @ Rr.inverted() @ T(-piv)
        child = next((c for c, v in SEGS.items() if v[0] == seg), None)
        if child: p = W[seg] @ SEGS[child][1]
    for g, o in OWNER.items():
        if o in segs and (armour or not g.startswith("A:")): inst(g, W[o])
    return W

def place_rest(seg, Ft, origin, k=1.0):
    """Put a figure part (and the parts it owns) so its rest frame (origin, x = its 'up', z = its front) lands on Ft."""
    Mx = Ft @ S(k) @ frame(origin, V((0, 0, 1)), V((0, -1, 0))).inverted()
    for g, o in OWNER.items():
        if o == seg: inst(g, Mx)
    return Mx

def shoot(out, scale=0.5, yaw=-38, pitch=14, dk=1.15, w=1600, h=1000):
    """Ground the build, light it in the dark studio and render. FIXDIST/FIXZ give every build the same camera
    distance and target height, so renders compare at true scale."""
    import mech11
    lo, hi = ground(0.0)
    c = (lo + hi) / 2; size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
    hf = 2 * math.atan(18 / 70); vf = 2 * math.atan(18 * h / w / 70)      # 36 mm sensor, 70 mm lens
    hz, hxy = hi.z - lo.z, max(hi.x - lo.x, hi.y - lo.y)
    dist = max(hz / (2 * math.tan(vf / 2)), hxy / (2 * math.tan(hf / 2))) * float(os.environ.get("DK", dk))
    if os.environ.get("FIXDIST"):
        dist = float(os.environ["FIXDIST"]); c = V((c.x, c.y, float(os.environ.get("FIXZ", c.z))))
    sc = bpy.context.scene
    fly.studio(sc, target=c, dist=dist, lens=70, yaw=yaw, pitch=pitch, floor_z=0.0)
    mech11.dark_studio(sc, c)
    sc.cycles.samples = int(96 * scale) or 8
    sc.cycles.max_bounces = 12; sc.cycles.transmission_bounces = 12; sc.cycles.glossy_bounces = 6
    print("bounds", lo, hi)
    fly.render(sc, out, int(w * scale), int(h * scale))
