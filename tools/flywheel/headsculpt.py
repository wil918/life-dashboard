# Mech head built on the user's head sculpt (female_head_sculpt.glb, prepared by headprep.py into headbase.glb).
# The sculpt is split under the jaw: the head becomes a white shell, the neck a frosted sleeve over the chrome core.
# Panel seams are cut in as grooves; the eyes are smoke-glass lenses with a lit iris; the back of the skull has a
# frosted window with chrome rings behind it; two dark cables play the sternocleidomastoid muscles.
import os, math, bmesh, bpy
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import fly
from fly import link, smooth
from mech6 import V, ball, ring, rod

BASE = os.path.join(os.path.dirname(__file__), "headbase.glb")
S = 1.0                     # sculpt units to figure units
EYE_Z = 2.347               # sculpt landmarks (sculpt faces +x, z up)
EYE = Vector((0.575, 0.239, 2.347)); EYE_R = 0.114
DROP = 0.0                  # how much lower the head sits than the old one (shorter neck)
Z_CUT = 1.42                # sculpt height where the white neck hands over to the frosted one
AX = 0.15                   # x of the vertical axis used to place seams by (angle, z)

def _import():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=BASE)
    new = [o for o in bpy.data.objects if o not in before]
    ob = [o for o in new if o.type == 'MESH'][0]
    for o in new:
        if o is not ob: bpy.data.objects.remove(o)
    ob.parent = None
    for col in list(ob.users_collection): col.objects.unlink(ob)
    fly.COL.objects.link(ob)
    return ob

def _split(me, co, no, keep_above, fill):
    bm = bmesh.new(); bm.from_mesh(me)
    res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no,
                                 clear_inner=keep_above, clear_outer=not keep_above)
    if fill:
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    bm.to_mesh(me); bm.free()

def head_sculpt(c, neck_base=V(0, 0.02, 12.75), neck_y=0.02):
    c = Vector(c)
    eye_w = c.z - 0.05 * 0.86 - DROP          # head sits a little lower: a shorter neck
    # placement: eye line at the old eye height; the sculpt's neck centred on the body's neck socket
    T = Vector((c.x, neck_y + S * (-0.2), eye_w - S * EYE_Z))
    M = Matrix.Translation(T) @ Matrix.Rotation(-math.pi / 2, 4, 'Z') @ Matrix.Scale(S, 4)
    W = lambda p: M @ Vector(p)                       # sculpt point -> world
    src = _import(); src.data.transform(M); src.matrix_world = Matrix()
    for p in src.data.polygons: p.use_smooth = True
    # split plane: under the jaw from the throat back to the nape, so the jaw keeps the sculpt's form; the neck ends inside the chest
    jaw_co, jaw_no = W((0.3, 0, 1.36)), (M.to_3x3() @ Vector((0.3, 0, 0.75))).normalized()   # below the jaw: throat to nape
    # the neck: a clean frosted loft through sections measured off the sculpt's neck (its own surface is too noisy under frost)
    full = BVHTree.FromObject(src, bpy.context.evaluated_depsgraph_get())
    def ray(a, z):
        d = Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0))
        o, dd = W(Vector((AX, 0, z)) + d * 3), (M.to_3x3() @ -d).normalized()
        return full.ray_cast(o, dd)[0]
    rings = []
    # from just above the hand-over (overlapping the white neck so they read as one form) down to the base of the
    # neck, at the sculpt's own thickness; then flaring by hand into the trapezius and down to the sternum
    zs = [1.56 - (1.56 - 1.05) * t / 8 for t in range(9)]          # up to just under the jaw, sleeving the white neck
    for z in zs:
        f, b_, sd = ray(0, z), ray(180, z), ray(90, z)
        cen = (f + b_) / 2; rings.append((cen, (0, 0, 1), (1, 0, 0), abs(sd.x - c.x) * 1.03, (b_ - f).length / 2 * 1.03))
    base = rings[-1][0]
    for zw, rx, ry, dy in ((12.72, 0.42, 0.43, 0.01), (12.62, 0.62, 0.45, 0.02), (12.54, 0.86, 0.47, 0.03), (12.47, 1.0, 0.48, 0.04), (12.4, 1.0, 0.45, 0.04)):
        rings.append((V(c.x, base.y + dy, zw), (0, 0, 1), (1, 0, 0), rx, ry))
    rings.reverse()
    import mech3
    neck = mech3.loft(rings, "frostS"); neck.name = "neckS"
    # the white ends on a line parallel to the jaw (low at the throat, higher at the nape), inside the frosted sleeve
    _split(src.data, W((0.25, 0, 1.4)), (M.to_3x3() @ Vector((0.25, 0, 0.97))).normalized(), True, False)
    head = src; head.name = "head"
    link(head, "whiteS")
    bvh = BVHTree.FromObject(head, bpy.context.evaluated_depsgraph_get())

    def on(a, z, off=0.0):
        """Surface point of the head at angle a (deg from the front, + toward figure +x) and sculpt height z."""
        d = Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0))
        o, dd = W(Vector((AX, 0, z)) + d * 3), (M.to_3x3() @ -d).normalized()
        loc, n, i, dist = bvh.ray_cast(o, dd)
        if loc is None: return None
        return loc + n * off

    # seams: thin tubes along the surface, cut into the shell as grooves
    cutters = []
    def seam(pts, r=0.013):
        P = [on(a, z) for a, z in pts]; P = [p for p in P if p is not None]
        cu = fly.cable(P, r, "chrome"); cu.data.resolution_u = 24
        me = bpy.data.meshes.new_from_object(cu.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(cu); o = bpy.data.objects.new("seam", me); fly.COL.objects.link(o); cutters.append(o)
    for s in (-1, 1):
        # faceplate: temple, down in front of the ear, along the jaw to the chin
        seam([(s * 55, 2.78), (s * 72, 2.6), (s * 80, 2.35), (s * 80, 2.1), (s * 72, 1.88), (s * 50, 1.68), (s * 22, 1.57), (0, 1.555)])
        seam([(s * 55, 2.78), (s * 28, 2.92), (0, 2.95)])                      # brow band over the forehead
        seam([(s * 112, 2.45), (s * 140, 2.4), (s * 180, 2.38)])               # under the back window
    seam([(0, 2.95), (0, 3.1), (0, 3.22)])                                      # crown line
    seam([(180, 3.18), (180, 2.95), (180, 2.75)])
    # one boolean for all the seams
    bpy.ops.object.select_all(action='DESELECT')
    for o in cutters: o.select_set(True)
    bpy.context.view_layer.objects.active = cutters[0]; bpy.ops.object.join(); cut = bpy.context.object
    cut.hide_render = True; cut.hide_viewport = True
    m = head.modifiers.new("seams", 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cut; m.solver = 'EXACT'

    # back of the skull: a frosted window with chrome rings behind it
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, location=W((-0.78, 0, 2.66))); win = bpy.context.object
    win.scale = (0.36 * S, 0.33 * S, 0.3 * S); win.hide_render = True; win.hide_viewport = True
    frost = head.copy(); frost.data = head.data.copy(); fly.COL.objects.link(frost); frost.modifiers.clear(); link(frost, "frostS")
    mi = frost.modifiers.new("win", 'BOOLEAN'); mi.operation = 'INTERSECT'; mi.object = win; mi.solver = 'EXACT'
    md = head.modifiers.new("win", 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = win; md.solver = 'EXACT'
    for i in range(4): ring(W((-0.48 + 0.02 * i, 0, 2.45 + 0.13 * i)), 0.2 * S, 0.018, (0, 1, 0.25), m="chrome")
    ball(W((-0.3, 0, 2.6)), 0.12 * S, "dark", (1, 1, 1.2))

    # eyes: smoke-glass lenses in the sockets, a lit iris ring and a dark pupil
    for s in (-1, 1):
        e = W((EYE.x, s * EYE.y, EYE.z)); f = Vector((0, -1, 0))
        ball(e, EYE_R * S * 0.98, "smoke")
        ring(e + f * EYE_R * S * 0.93, 0.042 * S, 0.008, f, m="light")
        ball(e + f * EYE_R * S * 0.9, 0.022 * S, "dark", (1, 0.4, 1))

    # sternocleidomastoid: from behind the jaw, inside the skull, down outside the frosted neck into the chest
    bn = BVHTree.FromObject(neck, bpy.context.evaluated_depsgraph_get())
    for s in (-1, 1):
        # top: a chrome socket set into the skull just behind and below the ear, where the real muscle attaches
        sock = on(s * 116, 2.0); sn = (sock - on(s * 116, 2.0, -0.2)).normalized()
        bot = V(s * 0.1, -0.33, 12.5)                                          # into the sternum
        mid_s = Vector((0.2, s * 0.25, 1.3)); d = (M.to_3x3() @ Vector((0.6, s * 0.8, 0))).normalized()
        loc, n, i, dist = bn.ray_cast(W(mid_s) + d * 2, -d)
        mid = (loc + n * 0.06) if loc else W(mid_s)
        under = W((0.02, s * 0.44, 1.72)) + sn * 0.02                         # past the jaw angle, hugging the neck
        start = sock + sn * 0.06
        fly.cable([sock - sn * 0.03, start + sn * 0.02 + V(0, 0, -0.04), under, mid, bot], 0.045, "cablek")
        ring(sock + sn * 0.005, 0.07, 0.018, sn, m="chrome")                  # flush socket ring
        rod(sock - sn * 0.01, sock + sn * 0.07, 0.06, "chrome")                # short sleeve the cable leaves from
    return head
